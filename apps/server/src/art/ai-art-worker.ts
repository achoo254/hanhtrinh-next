/**
 * The server's own drawer for the people who are not drawn on the owner's PC: it runs inside the server process (like
 * the reminder job), takes waiting `openai`/`gemini` jobs a few at a time, draws each with the person's own key and
 * stores the result exactly as the PC agent's. Each claim has a lease, so a server stopped mid-drawing leaves the job
 * to be picked up again (or given up after ART_MAX_ATTEMPTS), never stuck.
 *
 * A refused key, a used-up quota or a refusal to draw fails the job at once with that code: retrying would only spend
 * the person's money or hit the same wall. Anything else (network, timeout, 5xx) goes back to the queue.
 */
import type { SecretCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import { readFile } from 'node:fs/promises';
import type { AiImageApis } from '../config';
import { AiProviderError, drawWithAiKey } from './ai-image-providers';
import { openAiKey } from './ai-keys';
import { isImageType, type ArtFiles } from './art-files';
import { claimAiJobs, completeJob, failJob, giveUpJob, jobInput } from './art-job-claims';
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
}

export interface AiWorkerRun {
  readonly done: number;
  readonly failed: number;
}

async function drawOne(deps: AiWorkerDeps, job: ArtJobRow, now: () => Date): Promise<boolean> {
  const { db, files } = deps;
  const key = await openAiKey(db, deps.secrets, job.accountId);
  if (!key || key.provider !== job.engine) {
    // The key was deleted, or swapped for the other service, after the job was queued.
    await giveUpJob(db, job.id, job.attempts, 'ai-key-missing', now());
    return false;
  }
  const input = await jobInput(db, files, job);
  if (!input || !isImageType(input.mediaType)) {
    await giveUpJob(db, job.id, job.attempts, 'input-missing', now());
    return false;
  }
  try {
    const reference = { bytes: await readFile(input.path), mediaType: input.mediaType };
    const picture = await drawWithAiKey(deps.apis, key.provider, key.key, reference, job.prompt);
    return await completeJob(db, files, job.id, job.attempts, picture.bytes, picture.type, now());
  } catch (error) {
    if (!(error instanceof AiProviderError)) {
      console.warn('ai art job failed', job.id, error instanceof Error ? error.name : 'error');
      await failJob(db, job.id, job.attempts, 'ai-error', now());
      return false;
    }
    // The message is only provider, code and status: never the key, never the service's text.
    console.warn('ai art job failed', job.id, error.message);
    if (error.code === 'ai-error') await failJob(db, job.id, job.attempts, 'ai-error', now());
    else await giveUpJob(db, job.id, job.attempts, error.code, now());
    return false;
  }
}

/** One pass: claims up to AI_JOBS_PER_RUN jobs and draws them side by side. */
export async function runAiArtWorker(deps: AiWorkerDeps): Promise<AiWorkerRun> {
  const now = deps.now ?? (() => new Date());
  const jobs = await claimAiJobs(deps.db, deps.files, AI_JOBS_PER_RUN, AI_LEASE_MS, now());
  const outcomes = await Promise.all(jobs.map((job) => drawOne(deps, job, now)));
  const done = outcomes.filter(Boolean).length;
  return { done, failed: outcomes.length - done };
}
