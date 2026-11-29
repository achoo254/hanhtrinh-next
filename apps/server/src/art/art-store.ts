/**
 * What the two sides of the artwork queue (docs/art-queue.md) share: the row types, the limits, the context of one
 * account, and the queries both the person's side and the drawing side (PC agent, AI worker) run.
 */
import type { SecretCipher } from '@hanhtrinh/crypto';
import { artJobs, artProfiles, positions, ART_ENGINES, ART_JOB_STATUSES, ART_KINDS, type Db } from '@hanhtrinh/db';
import { and, desc, eq, ne, or, sql } from 'drizzle-orm';
import type { AiImageApis, ServerConfig } from '../config';
import type { ArtFiles } from './art-files';

export type ArtKind = (typeof ART_KINDS)[number];
export type ArtJobStatus = (typeof ART_JOB_STATUSES)[number];
export type ArtEngine = (typeof ART_ENGINES)[number];
export type ArtJobRow = typeof artJobs.$inferSelect;

/** PC pictures per account per Vietnamese calendar month, and recap clips per calendar year (failed jobs not counted). */
export const MONTHLY_IMAGE_LIMIT = 20;
export const YEARLY_CLIP_LIMIT = 1;
/** Claims of one job before it is given up as failed. */
export const ART_MAX_ATTEMPTS = 3;
/**
 * Claims of an `openai`/`gemini` job whose lease ran out (server stopped mid-drawing) before it is given up: one more
 * try only, since the service may have drawn, and charged the person for, the lost picture.
 */
export const AI_LEASE_MAX_ATTEMPTS = 2;
/** How long a PC agent's claim holds a job without news from it; a heartbeat extends it by as much again. */
export const LEASE_MS = 15 * 60_000;

export interface ArtContext {
  readonly db: Db;
  readonly files: ArtFiles;
  readonly accountId: string;
  /** Accounts the owner's PC draws for (ART_PC_ACCOUNT_IDS). */
  readonly pcAccounts: ReadonlySet<string>;
  /** Seals the person's own AI key (MONEY_KEYS). */
  readonly secrets: SecretCipher;
  /** Where the image services are called, to check a key when it is saved. */
  readonly aiApis: AiImageApis;
}

/** The artwork context of one account, as the web routes and the MCP tools build it. */
export function artContextFor(config: ServerConfig, db: Db, files: ArtFiles, secrets: SecretCipher, accountId: string): ArtContext {
  return { db, files, accountId, pcAccounts: config.artPcAccountIds, secrets, aiApis: config.aiImageApis };
}

export async function profileOf(db: Db, accountId: string): Promise<typeof artProfiles.$inferSelect | null> {
  const [row] = await db.select().from(artProfiles).where(eq(artProfiles.accountId, accountId));
  return row ?? null;
}

/** The newest finished picture of a year: of the year itself, or of a job that started that year. */
export async function latestImageOfYear(db: Db, accountId: string, year: number): Promise<ArtJobRow | null> {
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

/** Finished pictures or clips of the same subject, other than `job`: replaced by it (status `replaced`, file deleted). */
/**
 * Holds, until the end of the transaction `tx`, a lock on one subject (account, kind, job or year), so two results of
 * the same subject finishing together are stored one after the other and the later one replaces the earlier.
 */
export async function lockSubject(tx: Db, job: Pick<ArtJobRow, 'accountId' | 'kind' | 'positionId' | 'year'>): Promise<void> {
  const subject = `art-subject:${job.accountId}:${job.kind}:${job.positionId ?? ''}:${job.year ?? ''}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${subject}, 0))`);
}

/** Holds, until the end of `tx`, a lock on one account's art requests, so a quota count and its insert are one step. */
export async function lockArtRequests(tx: Db, accountId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`art-request:${accountId}`}, 0))`);
}

export function sameSubject(job: Pick<ArtJobRow, 'id' | 'accountId' | 'kind' | 'positionId' | 'year'>) {
  return and(
    eq(artJobs.accountId, job.accountId),
    eq(artJobs.kind, job.kind),
    job.positionId === null ? sql`${artJobs.positionId} is null` : eq(artJobs.positionId, job.positionId),
    job.year === null ? sql`${artJobs.year} is null` : eq(artJobs.year, job.year),
    eq(artJobs.status, 'done'),
    ne(artJobs.id, job.id),
  );
}
