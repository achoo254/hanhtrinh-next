/**
 * The artwork queue (docs/art-queue.md). The person's side is scoped to one account like the career repositories;
 * the agent's side works across accounts but only ever through a job id and the attempt it was handed, so an agent
 * whose lease expired cannot write over the claim that replaced it.
 *
 * Files are written before the row that points at them is committed: a crash in between leaves a file no row names,
 * which `sweepArtFiles` deletes later, never a row without its file.
 */
import { artJobs, artProfiles, ART_JOB_STATUSES, ART_KINDS, accounts, positions, type Db } from '@hanhtrinh/db';
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { copyFile } from 'node:fs/promises';
import { saigonToday } from '../career/goal-progress';
import { HttpError } from '../http-error';
import { ArtFiles, type ImageType, type ResultType } from './art-files';
import { clipPrompt, positionPrompt, scenePrompt, yearPrompt } from './art-prompts';

export type ArtKind = (typeof ART_KINDS)[number];
export type ArtJobStatus = (typeof ART_JOB_STATUSES)[number];
export type ArtJobRow = typeof artJobs.$inferSelect;

/** Pictures per account per Vietnamese calendar month, and recap clips per calendar year (failed jobs not counted). */
export const MONTHLY_IMAGE_LIMIT = 20;
export const YEARLY_CLIP_LIMIT = 1;
/** Claims of one job before it is given up as failed. */
export const ART_MAX_ATTEMPTS = 3;
/** How long a claim holds a job without news from the agent; a heartbeat extends it by as much again. */
export const LEASE_MS = 15 * 60_000;
/** Jobs listed to the person. */
const LISTED_JOBS = 100;
/** Vietnam is UTC+7 all year (no daylight saving). */
const SAIGON_OFFSET_MS = 7 * 60 * 60_000;

export interface ArtContext {
  readonly db: Db;
  readonly files: ArtFiles;
  readonly accountId: string;
}

/** What a person asks to be drawn. */
export type ArtRequest =
  | { readonly kind: 'image'; readonly positionId: string; readonly year?: undefined; readonly scene?: string }
  | { readonly kind: 'image' | 'clip'; readonly year: number; readonly positionId?: undefined; readonly scene?: string };

export interface ArtJobInfo {
  readonly id: string;
  readonly kind: ArtKind;
  readonly positionId: string | null;
  readonly year: number | null;
  readonly status: ArtJobStatus;
  readonly attempts: number;
  readonly createdAt: Date;
  readonly finishedAt: Date | null;
  /** Where the person's browser reads the picture or clip, once done. */
  readonly fileUrl: string | null;
  readonly mediaType: string | null;
}

export interface ArtOverview {
  readonly portrait: { readonly present: boolean; readonly keep: boolean; readonly uploadedAt: Date | null };
  readonly hasReference: boolean;
  readonly quota: {
    readonly imagesThisMonth: number;
    readonly imageLimit: number;
    readonly imagesResetAt: Date;
    readonly clipsThisYear: number;
    readonly clipLimit: number;
    readonly clipsResetAt: Date;
  };
  readonly jobs: readonly ArtJobInfo[];
}

// Vietnamese calendar periods, as UTC instants ---------------------------------------------------------------------

function saigonParts(now: Date): { year: number; month: number } {
  const [year, month] = saigonToday(now).split('-').map(Number);
  return { year: year ?? 1970, month: month ?? 1 };
}

export function saigonMonthStart(now: Date, monthsAhead = 0): Date {
  const { year, month } = saigonParts(now);
  return new Date(Date.UTC(year, month - 1 + monthsAhead, 1) - SAIGON_OFFSET_MS);
}

export function saigonYearStart(now: Date, yearsAhead = 0): Date {
  return new Date(Date.UTC(saigonParts(now).year + yearsAhead, 0, 1) - SAIGON_OFFSET_MS);
}

// The person's side --------------------------------------------------------------------------------------------------

function jobInfo(row: ArtJobRow): ArtJobInfo {
  return {
    id: row.id,
    kind: row.kind as ArtKind,
    positionId: row.positionId,
    year: row.year,
    status: row.status as ArtJobStatus,
    attempts: row.attempts,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
    fileUrl: row.status === 'done' ? `/api/art/files/${row.id}` : null,
    mediaType: row.status === 'done' ? row.resultMime : null,
  };
}

async function profileOf(db: Db, accountId: string): Promise<typeof artProfiles.$inferSelect | null> {
  const [row] = await db.select().from(artProfiles).where(eq(artProfiles.accountId, accountId));
  return row ?? null;
}

/** Jobs of the kind created since `since` that count against the quota. */
async function countSince(db: Db, accountId: string, kind: ArtKind, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(artJobs)
    .where(and(eq(artJobs.accountId, accountId), eq(artJobs.kind, kind), gte(artJobs.createdAt, since), ne(artJobs.status, 'failed')));
  return row?.n ?? 0;
}

export async function artOverview(ctx: ArtContext, now: Date): Promise<ArtOverview> {
  const profile = await profileOf(ctx.db, ctx.accountId);
  const jobs = await ctx.db.select().from(artJobs).where(eq(artJobs.accountId, ctx.accountId)).orderBy(desc(artJobs.createdAt)).limit(LISTED_JOBS);
  return {
    portrait: { present: profile?.portraitMime != null, keep: profile?.keepPortrait ?? false, uploadedAt: profile?.portraitUploadedAt ?? null },
    hasReference: profile?.referenceMime != null,
    quota: {
      imagesThisMonth: await countSince(ctx.db, ctx.accountId, 'image', saigonMonthStart(now)),
      imageLimit: MONTHLY_IMAGE_LIMIT,
      imagesResetAt: saigonMonthStart(now, 1),
      clipsThisYear: await countSince(ctx.db, ctx.accountId, 'clip', saigonYearStart(now)),
      clipLimit: YEARLY_CLIP_LIMIT,
      clipsResetAt: saigonYearStart(now, 1),
    },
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

/** The newest finished picture of a year: of the year itself, or of a job that started that year. */
async function latestImageOfYear(db: Db, accountId: string, year: number): Promise<ArtJobRow | null> {
  const [row] = await db
    .select({ job: artJobs })
    .from(artJobs)
    .leftJoin(positions, and(eq(positions.accountId, artJobs.accountId), eq(positions.id, artJobs.positionId)))
    .where(
      and(
        eq(artJobs.accountId, accountId),
        eq(artJobs.kind, 'image'),
        eq(artJobs.status, 'done'),
        or(eq(artJobs.year, year), sql`extract(year from ${positions.startDate}) = ${year}`),
      ),
    )
    .orderBy(desc(artJobs.finishedAt))
    .limit(1);
  return row?.job ?? null;
}

/**
 * Queues a picture or a clip after the checks of docs/art-queue.md: the subject exists, there is something to draw
 * from, the quota has room, and no job for that subject is already waiting (the partial unique index decides races).
 */
export async function requestArt(ctx: ArtContext, request: ArtRequest, now: Date): Promise<ArtJobInfo> {
  const { db, accountId } = ctx;
  let prompt: string;
  if (request.kind === 'clip' && request.scene !== undefined) throw new HttpError(400, 'scene-only-for-pictures');
  if (request.positionId !== undefined) {
    const [position] = await db
      .select({ title: positions.title, industry: positions.industry, description: positions.description, company: positions.company })
      .from(positions)
      .where(and(eq(positions.accountId, accountId), eq(positions.id, request.positionId)));
    if (!position) throw new HttpError(404, 'position-not-found');
    prompt =
      request.scene === undefined ? positionPrompt(position) : scenePrompt({ scene: request.scene, title: position.title, company: position.company });
  } else if (request.kind === 'image') {
    const rows = await db
      .select({ title: positions.title, industry: positions.industry, company: positions.company })
      .from(positions)
      .where(and(eq(positions.accountId, accountId), sql`extract(year from ${positions.startDate}) <= ${request.year}`, or(sql`${positions.endDate} is null`, sql`extract(year from ${positions.endDate}) >= ${request.year}`)))
      .orderBy(asc(positions.startDate));
    prompt =
      request.scene === undefined
        ? yearPrompt(request.year, rows)
        : scenePrompt({ scene: request.scene, year: request.year, companies: rows.map((row) => row.company) });
  } else {
    if (!(await latestImageOfYear(db, accountId, request.year))) throw new HttpError(409, 'clip-needs-image');
    prompt = clipPrompt();
  }

  if (request.kind === 'image') {
    const profile = await profileOf(db, accountId);
    if (profile?.portraitMime == null && profile?.referenceMime == null) throw new HttpError(409, 'portrait-required');
    if ((await countSince(db, accountId, 'image', saigonMonthStart(now))) >= MONTHLY_IMAGE_LIMIT) {
      throw new HttpError(429, 'art-quota', { limit: MONTHLY_IMAGE_LIMIT, resetAt: saigonMonthStart(now, 1).toISOString() });
    }
  } else if ((await countSince(db, accountId, 'clip', saigonYearStart(now))) >= YEARLY_CLIP_LIMIT) {
    throw new HttpError(429, 'art-quota', { limit: YEARLY_CLIP_LIMIT, resetAt: saigonYearStart(now, 1).toISOString() });
  }

  try {
    const [row] = await db
      .insert(artJobs)
      .values({ accountId, kind: request.kind, positionId: request.positionId ?? null, year: request.year ?? null, status: 'pending', prompt, seed: randomSeed(), createdAt: now })
      .returning();
    if (!row) throw new Error('art job insert returned no row');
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

// The agent's side ---------------------------------------------------------------------------------------------------

/** The file a job is drawn from: the character reference or the portrait for a picture, the year's picture for a clip. */
export async function jobInput(db: Db, files: ArtFiles, job: ArtJobRow): Promise<{ path: string; mediaType: string } | null> {
  if (job.kind === 'clip') {
    const source = job.year === null ? null : await latestImageOfYear(db, job.accountId, job.year);
    return source?.resultMime ? { path: files.resultPath(job.accountId, source.id), mediaType: source.resultMime } : null;
  }
  const profile = await profileOf(db, job.accountId);
  if (profile?.referenceMime) return { path: files.referencePath(job.accountId), mediaType: profile.referenceMime };
  if (profile?.portraitMime) return { path: files.portraitPath(job.accountId), mediaType: profile.portraitMime };
  return null;
}

/** Jobs whose lease ran out go back to the queue, or are given up once they had ART_MAX_ATTEMPTS claims. */
export async function releaseExpiredLeases(db: Db, now: Date): Promise<void> {
  await db
    .update(artJobs)
    .set({
      status: sql`case when ${artJobs.attempts} >= ${ART_MAX_ATTEMPTS} then 'failed' else 'pending' end`,
      leaseUntil: null,
      error: 'lease-expired',
      finishedAt: sql`case when ${artJobs.attempts} >= ${ART_MAX_ATTEMPTS} then ${now.toISOString()}::timestamptz else null end`,
    })
    .where(and(eq(artJobs.status, 'working'), lt(artJobs.leaseUntil, now)));
}

/**
 * Takes the oldest waiting job that has something to draw from. Rows are locked with `FOR UPDATE SKIP LOCKED`, so two
 * agents never take the same job. A picture whose portrait was deleted meanwhile is given up on the spot.
 */
export async function claimNextJob(db: Db, files: ArtFiles, now: Date): Promise<ArtJobRow | null> {
  await releaseExpiredLeases(db, now);
  for (;;) {
    const claimed = await db.transaction(async (tx) => {
      const [next] = await tx.select({ id: artJobs.id }).from(artJobs).where(eq(artJobs.status, 'pending')).orderBy(asc(artJobs.createdAt), asc(artJobs.id)).limit(1).for('update', { skipLocked: true });
      if (!next) return null;
      const [row] = await tx
        .update(artJobs)
        .set({ status: 'working', attempts: sql`${artJobs.attempts} + 1`, leaseUntil: new Date(now.getTime() + LEASE_MS), error: null })
        .where(eq(artJobs.id, next.id))
        .returning();
      return row ?? null;
    });
    if (!claimed) return null;
    if (await jobInput(db, files, claimed)) return claimed;
    await db.update(artJobs).set({ status: 'failed', leaseUntil: null, error: 'input-missing', finishedAt: now }).where(eq(artJobs.id, claimed.id));
  }
}

/** The job, while it is still held by the claim of `attempt`; null otherwise. */
export async function heldJob(db: Db, jobId: string, attempt: number, now: Date): Promise<ArtJobRow | null> {
  const [row] = await db.select().from(artJobs).where(and(eq(artJobs.id, jobId), eq(artJobs.status, 'working'), eq(artJobs.attempts, attempt)));
  return row && row.leaseUntil && row.leaseUntil > now ? row : null;
}

export async function extendLease(db: Db, jobId: string, attempt: number, now: Date): Promise<Date | null> {
  const leaseUntil = new Date(now.getTime() + LEASE_MS);
  const rows = await db
    .update(artJobs)
    .set({ leaseUntil })
    .where(and(eq(artJobs.id, jobId), eq(artJobs.status, 'working'), eq(artJobs.attempts, attempt), sql`${artJobs.leaseUntil} > ${now.toISOString()}::timestamptz`))
    .returning({ id: artJobs.id });
  return rows.length > 0 ? leaseUntil : null;
}

/** Finished pictures or clips of the same subject, older than `job`: replaced by it. */
function sameSubject(job: ArtJobRow) {
  return and(
    eq(artJobs.accountId, job.accountId),
    eq(artJobs.kind, job.kind),
    job.positionId === null ? sql`${artJobs.positionId} is null` : eq(artJobs.positionId, job.positionId),
    job.year === null ? sql`${artJobs.year} is null` : eq(artJobs.year, job.year),
    eq(artJobs.status, 'done'),
    ne(artJobs.id, job.id),
  );
}

/**
 * Takes the agent's result for the claim of `attempt`. The first picture becomes the character reference; older
 * results of the same subject are deleted; the portrait is deleted once no picture waits for it, unless the person
 * keeps it. False when the claim is no longer the live one (the result is then dropped).
 */
export async function completeJob(db: Db, files: ArtFiles, jobId: string, attempt: number, bytes: Buffer, type: ResultType, now: Date): Promise<boolean> {
  const job = await heldJob(db, jobId, attempt, now);
  if (!job) return false;
  await files.write(files.resultPath(job.accountId, job.id), bytes);
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(artJobs)
      .set({ status: 'done', resultMime: type, leaseUntil: null, error: null, finishedAt: now })
      .where(and(eq(artJobs.id, job.id), eq(artJobs.status, 'working'), eq(artJobs.attempts, attempt)))
      .returning();
    if (!row) return null;
    const replaced = await tx.delete(artJobs).where(sameSubject(row)).returning({ id: artJobs.id });
    return { row, replaced: replaced.map((r) => r.id) };
  });
  if (!outcome) {
    await files.remove(files.resultPath(job.accountId, job.id));
    return false;
  }
  for (const id of outcome.replaced) await files.remove(files.resultPath(job.accountId, id));
  if (job.kind === 'image') await afterPicture(db, files, job.accountId, files.resultPath(job.accountId, job.id), type, now);
  return true;
}

async function afterPicture(db: Db, files: ArtFiles, accountId: string, picture: string, type: ResultType, now: Date): Promise<void> {
  const profile = await profileOf(db, accountId);
  if (!profile) return;
  if (profile.referenceMime === null && profile.portraitMime !== null) {
    await copyFile(picture, files.referencePath(accountId));
    await db.update(artProfiles).set({ referenceMime: type, updatedAt: now }).where(eq(artProfiles.accountId, accountId));
  }
  if (profile.keepPortrait || profile.portraitMime === null) return;
  const [waiting] = await db
    .select({ id: artJobs.id })
    .from(artJobs)
    .where(and(eq(artJobs.accountId, accountId), eq(artJobs.kind, 'image'), inArray(artJobs.status, ['pending', 'working'])))
    .limit(1);
  if (waiting) return;
  await db.update(artProfiles).set({ portraitMime: null, portraitUploadedAt: null, updatedAt: now }).where(eq(artProfiles.accountId, accountId));
  await files.remove(files.portraitPath(accountId));
}

/** The agent could not draw the job: back to the queue, or given up after ART_MAX_ATTEMPTS claims. */
export async function failJob(db: Db, jobId: string, attempt: number, error: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(artJobs)
    .set({
      status: sql`case when ${artJobs.attempts} >= ${ART_MAX_ATTEMPTS} then 'failed' else 'pending' end`,
      leaseUntil: null,
      error: error.slice(0, 500),
      finishedAt: sql`case when ${artJobs.attempts} >= ${ART_MAX_ATTEMPTS} then ${now.toISOString()}::timestamptz else null end`,
    })
    .where(and(eq(artJobs.id, jobId), eq(artJobs.status, 'working'), eq(artJobs.attempts, attempt)))
    .returning({ id: artJobs.id });
  return rows.length > 0;
}

/**
 * Deletes files no row names: folders of accounts that are gone, results of jobs that were deleted (their job record
 * was removed, a newer picture replaced them, or a crash came between file and row). Returns how many it removed.
 */
export async function sweepArtFiles(db: Db, files: ArtFiles): Promise<number> {
  let removed = 0;
  for (const accountId of await files.accountIds()) {
    const [account] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId));
    if (!account) {
      await files.removeAccount(accountId);
      removed += 1;
      continue;
    }
    const onDisk = await files.resultIds(accountId);
    if (onDisk.length === 0) continue;
    const kept = new Set(
      (await db.select({ id: artJobs.id }).from(artJobs).where(and(eq(artJobs.accountId, accountId), inArray(artJobs.status, ['done', 'working'])))).map((r) => r.id),
    );
    for (const id of onDisk) {
      if (kept.has(id)) continue;
      await files.remove(files.resultPath(accountId, id));
      removed += 1;
    }
  }
  return removed;
}
