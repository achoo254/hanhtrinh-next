/**
 * The drawing side of the artwork queue (docs/art-queue.md): the PC agent and the server's AI worker claim jobs, hold
 * them under a lease, and hand in a file or a failure. It works across accounts but only ever through a job id and the
 * attempt it was handed, so a drawer whose lease expired cannot write over the claim that replaced it.
 *
 * Files are written before the row that points at them is committed: a crash in between leaves a file no row names,
 * which `sweepArtFiles` deletes later, never a row without its file.
 */
import { artJobs, artProfiles, type Db } from '@hanhtrinh/db';
import { and, asc, eq, inArray, lt, notInArray, sql, type SQL } from 'drizzle-orm';
import { copyFile } from 'node:fs/promises';
import type { ArtFiles, ResultType } from './art-files';
import { AI_LEASE_MAX_ATTEMPTS, ART_MAX_ATTEMPTS, LEASE_MS, latestImageOfYear, lockSubject, profileOf, sameSubject, type ArtJobRow } from './art-store';

/** The engines the server's AI worker draws. */
const AI_ENGINES = ['openai', 'gemini'] as const;

/**
 * Who hands a job in: the PC agent may only touch `pc` jobs of the accounts it draws for (ART_PC_ACCOUNT_IDS), the AI
 * worker only `openai`/`gemini` jobs. Every call that reads or moves a held job is limited to its drawer's jobs.
 */
export type Drawer = { readonly kind: 'pc'; readonly accounts: ReadonlySet<string> } | { readonly kind: 'ai' };

export const AI_DRAWER: Drawer = { kind: 'ai' };

function drawerJobs(drawer: Drawer): SQL {
  if (drawer.kind === 'ai') return inArray(artJobs.engine, [...AI_ENGINES]);
  const accounts = [...drawer.accounts];
  if (accounts.length === 0) return sql`false`;
  return sql`(${eq(artJobs.engine, 'pc')} and ${inArray(artJobs.accountId, accounts)})`;
}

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

/**
 * Jobs whose lease ran out go back to the queue, or are given up once they had ART_MAX_ATTEMPTS claims
 * (AI_LEASE_MAX_ATTEMPTS for an `openai`/`gemini` job: the lost drawing may already have been charged).
 */
export async function releaseExpiredLeases(db: Db, now: Date): Promise<void> {
  const exhausted = sql`${artJobs.attempts} >= (case when ${inArray(artJobs.engine, [...AI_ENGINES])} then ${AI_LEASE_MAX_ATTEMPTS}::int else ${ART_MAX_ATTEMPTS}::int end)`;
  await db
    .update(artJobs)
    .set({
      status: sql`case when ${exhausted} then 'failed' else 'pending' end`,
      leaseUntil: null,
      error: 'lease-expired',
      finishedAt: sql`case when ${exhausted} then ${now.toISOString()}::timestamptz else null end`,
    })
    .where(and(eq(artJobs.status, 'working'), lt(artJobs.leaseUntil, now)));
}

/** Gives a job up for good with `error`, whatever attempt it is at (a refused key will not be accepted on a retry). */
export async function giveUpJob(db: Db, jobId: string, attempt: number, error: string, now: Date): Promise<void> {
  await db
    .update(artJobs)
    .set({ status: 'failed', leaseUntil: null, error, finishedAt: now })
    .where(and(eq(artJobs.id, jobId), eq(artJobs.status, 'working'), eq(artJobs.attempts, attempt)));
}

/**
 * Takes the oldest waiting job matching `where`, locked with `FOR UPDATE SKIP LOCKED` so two drawers never take the
 * same job, under a lease of `leaseMs`. A job with nothing left to draw from (portrait deleted meanwhile) is given up
 * on the spot and the next one is tried.
 */
async function claimOne(db: Db, files: ArtFiles, where: SQL | undefined, leaseMs: number, now: Date): Promise<ArtJobRow | null> {
  for (;;) {
    const claimed = await db.transaction(async (tx) => {
      const [next] = await tx
        .select({ id: artJobs.id })
        .from(artJobs)
        .where(and(eq(artJobs.status, 'pending'), where))
        .orderBy(asc(artJobs.createdAt), asc(artJobs.id))
        .limit(1)
        .for('update', { skipLocked: true });
      if (!next) return null;
      const [row] = await tx
        .update(artJobs)
        .set({ status: 'working', attempts: sql`${artJobs.attempts} + 1`, leaseUntil: new Date(now.getTime() + leaseMs), error: null })
        .where(eq(artJobs.id, next.id))
        .returning();
      return row ?? null;
    });
    if (!claimed) return null;
    if (await jobInput(db, files, claimed)) return claimed;
    await giveUpJob(db, claimed.id, claimed.attempts, 'input-missing', now);
  }
}

/**
 * The PC agent's next job: only `pc` jobs of the accounts the PC draws for. A `pc` job of any other account (queued
 * before ART_PC_ACCOUNT_IDS narrowed) is given up as `pc-not-allowed`, so the person can ask again with their own key.
 */
export async function claimNextJob(db: Db, files: ArtFiles, pcAccounts: ReadonlySet<string>, now: Date): Promise<ArtJobRow | null> {
  await releaseExpiredLeases(db, now);
  const allowed = [...pcAccounts];
  await db
    .update(artJobs)
    .set({ status: 'failed', error: 'pc-not-allowed', finishedAt: now })
    .where(and(eq(artJobs.status, 'pending'), eq(artJobs.engine, 'pc'), allowed.length > 0 ? notInArray(artJobs.accountId, allowed) : undefined));
  if (allowed.length === 0) return null;
  return claimOne(db, files, drawerJobs({ kind: 'pc', accounts: pcAccounts }), LEASE_MS, now);
}

/** Up to `limit` jobs for the AI worker, drawn with the person's own key at OpenAI or Gemini. */
export async function claimAiJobs(db: Db, files: ArtFiles, limit: number, leaseMs: number, now: Date): Promise<ArtJobRow[]> {
  await releaseExpiredLeases(db, now);
  const jobs: ArtJobRow[] = [];
  while (jobs.length < limit) {
    const job = await claimOne(db, files, drawerJobs(AI_DRAWER), leaseMs, now);
    if (!job) break;
    jobs.push(job);
  }
  return jobs;
}

/** The claim of `attempt` on a job of `drawer`, still in `working`. */
const heldBy = (drawer: Drawer, jobId: string, attempt: number): SQL | undefined =>
  and(eq(artJobs.id, jobId), eq(artJobs.status, 'working'), eq(artJobs.attempts, attempt), drawerJobs(drawer));

/** The job, while it is still held by the claim of `attempt` and belongs to `drawer`; null otherwise. */
export async function heldJob(db: Db, drawer: Drawer, jobId: string, attempt: number, now: Date): Promise<ArtJobRow | null> {
  const [row] = await db.select().from(artJobs).where(heldBy(drawer, jobId, attempt));
  return row && row.leaseUntil && row.leaseUntil > now ? row : null;
}

export async function extendLease(db: Db, drawer: Drawer, jobId: string, attempt: number, now: Date): Promise<Date | null> {
  const leaseUntil = new Date(now.getTime() + LEASE_MS);
  const rows = await db
    .update(artJobs)
    .set({ leaseUntil })
    .where(and(heldBy(drawer, jobId, attempt), sql`${artJobs.leaseUntil} > ${now.toISOString()}::timestamptz`))
    .returning({ id: artJobs.id });
  return rows.length > 0 ? leaseUntil : null;
}

/**
 * Takes the result for the claim of `attempt`. The first picture becomes the character reference; older results of
 * the same subject are marked replaced (files deleted, rows kept so the PC quota counts them); the portrait is
 * deleted once no picture waits for it, unless the person keeps it.
 * False when the claim is no longer the live one (the result is then dropped).
 */
export async function completeJob(
  db: Db,
  files: ArtFiles,
  drawer: Drawer,
  jobId: string,
  attempt: number,
  bytes: Buffer,
  type: ResultType,
  now: Date,
): Promise<boolean> {
  const job = await heldJob(db, drawer, jobId, attempt, now);
  if (!job) return false;
  await files.write(files.resultPath(job.accountId, job.id), bytes);
  const outcome = await db.transaction(async (tx) => {
    await lockSubject(tx, job);
    const [row] = await tx
      .update(artJobs)
      .set({ status: 'done', resultMime: type, leaseUntil: null, error: null, finishedAt: now })
      .where(heldBy(drawer, job.id, attempt))
      .returning();
    if (!row) return null;
    const replaced = await tx.update(artJobs).set({ status: 'replaced' }).where(sameSubject(row)).returning({ id: artJobs.id });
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

/** The drawer could not draw the job: back to the queue, or given up after ART_MAX_ATTEMPTS claims. */
export async function failJob(db: Db, drawer: Drawer, jobId: string, attempt: number, error: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(artJobs)
    .set({
      status: sql`case when ${artJobs.attempts} >= ${ART_MAX_ATTEMPTS} then 'failed' else 'pending' end`,
      leaseUntil: null,
      error: error.slice(0, 500),
      finishedAt: sql`case when ${artJobs.attempts} >= ${ART_MAX_ATTEMPTS} then ${now.toISOString()}::timestamptz else null end`,
    })
    .where(heldBy(drawer, jobId, attempt))
    .returning({ id: artJobs.id });
  return rows.length > 0;
}
