/**
 * The person's side of the artwork queue (docs/art-queue.md), scoped to one account like the career repositories:
 * the overview, the portrait, and asking for a picture or a clip. Which engine draws it is decided here: the owner's
 * PC for the accounts of ART_PC_ACCOUNT_IDS, the person's own OpenAI or Gemini key for everyone else.
 */
import { artJobs, artProfiles, positions } from '@hanhtrinh/db';
import { and, asc, desc, eq, isNotNull, ne, or, sql } from 'drizzle-orm';
import { HttpError } from '../http-error';
import type { ImageType } from './art-files';
import { drawingEngine, type AiKeyInfo, type DrawingEngine } from './ai-keys';
import { clipPrompt, positionPrompt, scenePrompt, yearPrompt } from './art-prompts';
import { checkOwnKeyRate, checkPcQuota, pcQuota, type PcQuota } from './art-quota';
import { latestImageOfYear, lockArtRequests, profileOf, type ArtContext, type ArtEngine, type ArtJobRow, type ArtJobStatus, type ArtKind } from './art-store';

/** Jobs listed to the person. */
const LISTED_JOBS = 100;

/** Why a job failed, said to the person; anything else a drawer reported stays internal. */
const PUBLIC_FAILURES = new Set(['ai-key-rejected', 'ai-quota', 'ai-refused', 'ai-bad-request', 'ai-timeout', 'ai-bad-response', 'ai-error', 'ai-key-missing', 'pc-not-allowed', 'input-missing']);

/** What a person asks to be drawn. */
export type ArtRequest =
  | { readonly kind: 'image'; readonly positionId: string; readonly year?: undefined; readonly scene?: string }
  | { readonly kind: 'image' | 'clip'; readonly year: number; readonly positionId?: undefined; readonly scene?: string };

export interface ArtJobInfo {
  readonly id: string;
  readonly kind: ArtKind;
  readonly engine: ArtEngine;
  readonly positionId: string | null;
  readonly year: number | null;
  readonly status: ArtJobStatus;
  readonly attempts: number;
  readonly createdAt: Date;
  readonly finishedAt: Date | null;
  /** Why a failed job failed (`ai-key-rejected`, `ai-quota`, …); null otherwise. */
  readonly error: string | null;
  /** Where the person's browser reads the picture or clip, once done. */
  readonly fileUrl: string | null;
  readonly mediaType: string | null;
}

export interface ArtOverview {
  /** Who draws the next picture: `pc`, `openai`, `gemini`, or `none` (no key yet: only uploads). */
  readonly engine: DrawingEngine;
  /** The person's own key, never the key itself. */
  readonly aiKey: AiKeyInfo | null;
  readonly portrait: { readonly present: boolean; readonly keep: boolean; readonly uploadedAt: Date | null };
  readonly hasReference: boolean;
  /** The quota of pictures and clips drawn on the PC (only the PC's accounts are held to it). */
  readonly quota: PcQuota;
  readonly jobs: readonly ArtJobInfo[];
}

export function jobInfo(row: ArtJobRow): ArtJobInfo {
  return {
    id: row.id,
    kind: row.kind as ArtKind,
    engine: row.engine as ArtEngine,
    positionId: row.positionId,
    year: row.year,
    status: row.status as ArtJobStatus,
    attempts: row.attempts,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
    error: row.status === 'failed' && row.error !== null && PUBLIC_FAILURES.has(row.error) ? row.error : null,
    fileUrl: row.status === 'done' ? `/api/art/files/${row.id}` : null,
    mediaType: row.status === 'done' ? row.resultMime : null,
  };
}

export async function artOverview(ctx: ArtContext, now: Date): Promise<ArtOverview> {
  const profile = await profileOf(ctx.db, ctx.accountId);
  const { engine, key } = await drawingEngine(ctx);
  // Replaced jobs only count against the quota; their files are gone.
  const jobs = await ctx.db.select().from(artJobs).where(and(eq(artJobs.accountId, ctx.accountId), ne(artJobs.status, 'replaced'))).orderBy(desc(artJobs.createdAt)).limit(LISTED_JOBS);
  return {
    engine,
    aiKey: key,
    portrait: { present: profile?.portraitMime != null, keep: profile?.keepPortrait ?? false, uploadedAt: profile?.portraitUploadedAt ?? null },
    hasReference: profile?.referenceMime != null,
    quota: await pcQuota(ctx.db, ctx.accountId, now),
    jobs: jobs.map(jobInfo),
  };
}

/**
 * Stores a new portrait, replacing the old one. The character reference drawn from the old portrait goes too: the
 * next picture is drawn from the new face and becomes the new reference.
 */
export async function savePortrait(ctx: ArtContext, bytes: Buffer, type: ImageType, now: Date): Promise<void> {
  await ctx.files.write(ctx.files.portraitPath(ctx.accountId), bytes);
  await ctx.db
    .insert(artProfiles)
    .values({ accountId: ctx.accountId, portraitMime: type, portraitUploadedAt: now, referenceMime: null, updatedAt: now })
    .onConflictDoUpdate({ target: artProfiles.accountId, set: { portraitMime: type, portraitUploadedAt: now, referenceMime: null, updatedAt: now } });
  await ctx.files.remove(ctx.files.referencePath(ctx.accountId));
}

export async function setKeepPortrait(ctx: ArtContext, keep: boolean, now: Date): Promise<void> {
  await ctx.db
    .insert(artProfiles)
    .values({ accountId: ctx.accountId, keepPortrait: keep, updatedAt: now })
    .onConflictDoUpdate({ target: artProfiles.accountId, set: { keepPortrait: keep, updatedAt: now } });
}

/** Deletes the portrait and the character reference (both show the person's face); drawn pictures stay. */
export async function removePortrait(ctx: ArtContext, now: Date): Promise<void> {
  await ctx.db.update(artProfiles).set({ portraitMime: null, portraitUploadedAt: null, referenceMime: null, updatedAt: now }).where(eq(artProfiles.accountId, ctx.accountId));
  await ctx.files.remove(ctx.files.portraitPath(ctx.accountId));
  await ctx.files.remove(ctx.files.referencePath(ctx.accountId));
}

function isUniqueViolation(error: unknown): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if ((e as Error & { code?: unknown }).code === '23505') return true;
  }
  return false;
}

/** A random seed for ComfyUI, kept on the job so a retry draws the same picture. */
function randomSeed(): number {
  return Math.floor(Math.random() * 2_147_483_647);
}

async function promptFor(ctx: ArtContext, request: ArtRequest): Promise<string> {
  const { db, accountId } = ctx;
  if (request.positionId !== undefined) {
    const [position] = await db
      .select({ title: positions.title, industry: positions.industry, description: positions.description, company: positions.company })
      .from(positions)
      .where(and(eq(positions.accountId, accountId), eq(positions.id, request.positionId)));
    if (!position) throw new HttpError(404, 'position-not-found');
    return request.scene === undefined ? positionPrompt(position) : scenePrompt({ scene: request.scene, title: position.title, company: position.company });
  }
  if (request.kind === 'image') {
    const rows = await db
      .select({ title: positions.title, industry: positions.industry, company: positions.company })
      .from(positions)
      .where(and(eq(positions.accountId, accountId), sql`extract(year from ${positions.startDate}) <= ${request.year}`, or(sql`${positions.endDate} is null`, sql`extract(year from ${positions.endDate}) >= ${request.year}`)))
      .orderBy(asc(positions.startDate));
    return request.scene === undefined ? yearPrompt(request.year, rows) : scenePrompt({ scene: request.scene, year: request.year, companies: rows.map((row) => row.company) });
  }
  if (!(await latestImageOfYear(db, accountId, request.year))) throw new HttpError(409, 'clip-needs-image');
  return clipPrompt();
}

/**
 * Queues a picture or a clip after the checks of docs/art-queue.md: who draws it (the PC for its accounts, otherwise
 * the person's own key, and clips only on the PC), the subject exists, there is something to draw from, the quota
 * (PC) or rate limit (own key) has room, and no job for that subject is already waiting (the partial unique index
 * decides races).
 */
export async function requestArt(ctx: ArtContext, request: ArtRequest, now: Date): Promise<ArtJobInfo> {
  const { db, accountId } = ctx;
  if (request.kind === 'clip' && request.scene !== undefined) throw new HttpError(400, 'scene-only-for-pictures');
  const { engine } = await drawingEngine(ctx);
  if (request.kind === 'clip' && engine !== 'pc') throw new HttpError(409, 'clip-pc-only');
  if (engine === 'none') throw new HttpError(409, 'ai-key-required');
  const prompt = await promptFor(ctx, request);

  if (request.kind === 'image') {
    const profile = await profileOf(db, accountId);
    if (profile?.portraitMime == null && profile?.referenceMime == null) throw new HttpError(409, 'portrait-required');
  }
  try {
    // The count and the insert under one per-account lock: two requests at once cannot both take the last place.
    const row = await db.transaction(async (tx) => {
      await lockArtRequests(tx, accountId);
      if (engine === 'pc') await checkPcQuota(tx, accountId, request.kind, now);
      else await checkOwnKeyRate(tx, accountId, now);
      const [inserted] = await tx
        .insert(artJobs)
        .values({ accountId, kind: request.kind, engine, positionId: request.positionId ?? null, year: request.year ?? null, status: 'pending', prompt, seed: randomSeed(), createdAt: now })
        .returning();
      if (!inserted) throw new Error('art job insert returned no row');
      return inserted;
    });
    return jobInfo(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'art-job-pending');
    throw error;
  }
}

/** The file of a finished job of this account; null for anything else (another account's id included). */
export async function doneJobFile(ctx: ArtContext, jobId: string): Promise<{ path: string; mediaType: string } | null> {
  const [row] = await ctx.db
    .select({ mime: artJobs.resultMime })
    .from(artJobs)
    .where(and(eq(artJobs.id, jobId), eq(artJobs.accountId, ctx.accountId), eq(artJobs.status, 'done'), isNotNull(artJobs.resultMime)));
  if (!row?.mime) return null;
  return { path: ctx.files.resultPath(ctx.accountId, jobId), mediaType: row.mime };
}
