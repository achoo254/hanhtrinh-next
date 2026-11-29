/**
 * The server's own drawer for the people who are not drawn on the owner's PC: it runs inside the server process (like
 * the reminder job), takes waiting `openai`/`gemini` jobs a few at a time, draws each with the person's own key and
 * stores the result exactly as the PC agent's. Each claim has a lease, so a server stopped mid-drawing leaves the job
 * to be picked up once more (AI_LEASE_MAX_ATTEMPTS), never stuck.
 *
 * Every drawing may cost the person money, so a job goes back to the queue only when the service surely did not draw
 * it: no answer ever came, or it failed with a 5xx (`ai-error`, up to ART_MAX_ATTEMPTS claims). Any other failure (a
 * refused key or request, a used-up quota, a refusal to draw, a timeout after the request went out, an answer without
 * a usable picture) fails the job at once with its code.
 */
import type { SecretCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import { readFile } from 'node:fs/promises';
import type { AiImageApis } from '../config';
import { AiProviderError, DRAW_TIMEOUT_MS, drawWithAiKey, isRetryableAiFailure, type ReferenceImage } from './ai-image-providers';
import { openAiKey } from './ai-keys';
import { isImageType, type ArtFiles } from './art-files';
import { AI_DRAWER, claimAiJobs, completeJob, failJob, giveUpJob, jobInput } from './art-job-claims';
import type { ArtJobRow } from './art-store';

/** Jobs drawn at once: each holds a picture of a few MB in memory, on a server with little to spare. */
export const AI_JOBS_PER_RUN = 2;
/** Longer than one drawing may take (DRAW_TIMEOUT_MS), so a live drawing never loses its claim. */
export const AI_LEASE_MS = 5 * 60_000;

export interface AiWorkerDeps {
  readonly db: Db;
  readonly files: ArtFiles;
  readonly secrets: SecretCipher;
  readonly apis: AiImageApis;
  readonly now?: () => Date;
  /** How long one drawing may take; DRAW_TIMEOUT_MS unless a test shortens it. */
  readonly drawTimeoutMs?: number;
}

export interface AiWorkerRun {
  readonly done: number;
  readonly failed: number;
}

type Picture = Awaited<ReturnType<typeof drawWithAiKey>>;

/** Asks the service for the picture; null when the job was failed or given up (with the reason stored on it). */
async function draw(deps: AiWorkerDeps, job: ArtJobRow, now: () => Date): Promise<Picture | null> {
  const { db, files } = deps;
  const key = await openAiKey(db, deps.secrets, job.accountId);
  if (!key || key.provider !== job.engine) {
    // The key was deleted, or swapped for the other service, after the job was queued.
    await giveUpJob(db, job.id, job.attempts, 'ai-key-missing', now());
    return null;
  }
  const input = await jobInput(db, files, job);
  if (!input || !isImageType(input.mediaType)) {
    await giveUpJob(db, job.id, job.attempts, 'input-missing', now());
    return null;
  }
  let reference: ReferenceImage;
  try {
    reference = { bytes: await readFile(input.path), mediaType: input.mediaType };
  } catch (error) {
    // Nothing was sent to the service yet: safe to try again.
    console.warn('ai art job failed', job.id, error instanceof Error ? error.name : 'error');
    await failJob(db, AI_DRAWER, job.id, job.attempts, 'input-unreadable', now());
    return null;
  }
  try {
    return await drawWithAiKey(deps.apis, key.provider, key.key, reference, job.prompt, deps.drawTimeoutMs ?? DRAW_TIMEOUT_MS);
  } catch (error) {
    const code = error instanceof AiProviderError ? error.code : 'ai-bad-response';
    // The message is only provider, code and status: never the key, never the service's text.
    console.warn('ai art job failed', job.id, error instanceof AiProviderError ? error.message : error instanceof Error ? error.name : 'error');
    if (isRetryableAiFailure(code)) await failJob(db, AI_DRAWER, job.id, job.attempts, code, now());
    else await giveUpJob(db, job.id, job.attempts, code, now());
    return null;
  }
}

async function drawOne(deps: AiWorkerDeps, job: ArtJobRow, now: () => Date): Promise<boolean> {
  const picture = await draw(deps, job, now);
  if (!picture) return false;
  try {
    return await completeJob(deps.db, deps.files, AI_DRAWER, job.id, job.attempts, picture.bytes, picture.type, now());
  } catch (error) {
    // The picture was drawn (and paid for) but could not be stored: drawing it again would charge the person twice.
    console.warn('ai art job not stored', job.id, error instanceof Error ? error.name : 'error');
    await giveUpJob(deps.db, job.id, job.attempts, 'store-failed', now());
    return false;
  }
}

/**
 * One pass: claims up to AI_JOBS_PER_RUN jobs and draws them side by side. It returns only once every drawing has
 * settled, even when one throws, so the caller's "a pass is running" flag never lets a second pass start beside it.
 */
export async function runAiArtWorker(deps: AiWorkerDeps): Promise<AiWorkerRun> {
  const now = deps.now ?? (() => new Date());
  const jobs = await claimAiJobs(deps.db, deps.files, AI_JOBS_PER_RUN, AI_LEASE_MS, now());
  const outcomes = await Promise.allSettled(jobs.map((job) => drawOne(deps, job, now)));
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status === 'rejected') console.warn('ai art job crashed', jobs[index]?.id, outcome.reason instanceof Error ? outcome.reason.name : 'error');
  }
  const done = outcomes.filter((outcome) => outcome.status === 'fulfilled' && outcome.value).length;
  return { done, failed: outcomes.length - done };
}
