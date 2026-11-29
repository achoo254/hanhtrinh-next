/**
 * The PC agent's side of the artwork queue (docs/art-queue.md). The agent authenticates with `Authorization: Bearer
 * <AGENT_TOKEN>`; it calls from a script, without an Origin or a session, so app.ts mounts this ahead of the
 * same-origin check. The input file of a claimed job is fetched by a short-lived signed URL instead, so the agent can
 * hand it to any HTTP client.
 *
 *   POST /api/agent/claim                              204 none waiting, 200 {job}
 *   GET  /api/agent/inputs/:id?attempt&exp&sig         the portrait, reference or source picture
 *   POST /api/agent/jobs/:id/heartbeat?attempt=N       200 {leaseUntil}
 *   POST /api/agent/jobs/:id/result?attempt=N          raw picture or clip body, 204
 *   POST /api/agent/jobs/:id/fail?attempt=N            {error}, 204
 * A claim that is no longer live, or a job that is not a `pc` job of ART_PC_ACCOUNT_IDS, answers 409 `lease-lost`
 * (404 for the input); without AGENT_TOKEN everything answers 503.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Db } from '@hanhtrinh/db';
import express, { type RequestHandler, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { idParam, parseBody } from '../career/career-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { isMissing, sniffMediaType, type ArtFiles } from './art-files';
import { workflowOf } from './art-prompts';
import { claimNextJob, completeJob, extendLease, failJob, heldJob, jobInput, type Drawer } from './art-job-claims';
import type { ArtJobRow } from './art-store';

/** Largest result accepted: a 10 s clip at 1152×720, 32 fps, is around 10 MB. */
export const RESULT_MAX_BYTES = 25 * 1024 * 1024;
/** How long the signed input URL of a claim works. */
export const INPUT_URL_TTL_MS = 10 * 60_000;
const BEARER = /^Bearer +(\S+)$/i;

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

/** The signature of an input URL: HMAC over job, attempt and expiry, keyed from the agent token. */
export function inputSignature(agentToken: string, jobId: string, attempt: number, exp: number): string {
  return createHmac('sha256', sha256(`art-input:${agentToken}`)).update(`${jobId}.${attempt}.${exp}`).digest('base64url');
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const FailInput = z.strictObject({ error: z.string().trim().min(1).max(500) });

function attemptParam(value: unknown): number {
  const attempt = typeof value === 'string' && /^\d{1,3}$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isInteger(attempt) || attempt < 1) throw new HttpError(400, 'invalid-input', { field: 'attempt' });
  return attempt;
}

export function agentRoutes(config: ServerConfig, db: Db, files: ArtFiles, now: () => Date = () => new Date()): Router {
  const router = express.Router();
  const token = config.agentToken;
  const tokenHash = token ? sha256(token) : null;
  // The agent token reaches only `pc` jobs of the accounts the PC draws for, never a job the AI worker holds.
  const pc: Drawer = { kind: 'pc', accounts: config.artPcAccountIds };

  router.use('/api/agent', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // One agent polls every 30 s and posts a few times per job: far below this, a runaway loop above it.
  router.use('/api/agent', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, handler: (_req, res) => res.status(429).json({ error: 'rate-limited' }) }));

  router.get('/api/agent/inputs/:id', async (req, res) => {
    if (!token) throw new HttpError(503, 'agent-disabled');
    const id = idParam(req.params.id);
    const attempt = attemptParam(req.query.attempt);
    const exp = typeof req.query.exp === 'string' && /^\d{1,15}$/.test(req.query.exp) ? Number(req.query.exp) : 0;
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
    if (exp < now().getTime() || !sameText(sig, inputSignature(token, id, attempt, exp))) throw new HttpError(403, 'invalid-signature');
    const job = await heldJob(db, pc, id, attempt, now());
    const input = job ? await jobInput(db, files, job) : null;
    if (!input) throw new HttpError(404, 'not-found');
    res.type(input.mediaType);
    res.sendFile(input.path, { dotfiles: 'deny' }, (error) => {
      if (!error || res.headersSent) return;
      res.status(isMissing(error) ? 404 : 500).json({ error: isMissing(error) ? 'not-found' : 'server-error' });
    });
  });

  const authenticate: RequestHandler = (req, _res, next) => {
    if (!tokenHash) throw new HttpError(503, 'agent-disabled');
    const presented = BEARER.exec(req.headers.authorization ?? '')?.[1];
    if (!presented || !timingSafeEqual(sha256(presented), tokenHash)) throw new HttpError(401, 'invalid-token');
    next();
  };
  router.use(['/api/agent/claim', '/api/agent/jobs'], authenticate);

  const claimView = (job: ArtJobRow): Record<string, unknown> => {
    if (!token || !job.leaseUntil) throw new Error('agent: claimed job without token or lease');
    const exp = now().getTime() + INPUT_URL_TTL_MS;
    const sig = inputSignature(token, job.id, job.attempts, exp);
    return {
      id: job.id,
      attempt: job.attempts,
      kind: job.kind,
      ...workflowOf(job.kind === 'clip' ? 'clip' : 'image'),
      prompt: job.prompt,
      seed: job.seed,
      inputUrl: `${config.publicUrl}/api/agent/inputs/${job.id}?attempt=${job.attempts}&exp=${exp}&sig=${sig}`,
      leaseUntil: job.leaseUntil.toISOString(),
    };
  };

  router.post('/api/agent/claim', async (_req, res) => {
    // Only `pc` jobs of the accounts the PC draws for (ART_PC_ACCOUNT_IDS); the AI worker draws the others.
    const job = await claimNextJob(db, files, config.artPcAccountIds, now());
    if (!job) {
      res.status(204).end();
      return;
    }
    console.info('art job claimed', job.id, job.kind, `attempt ${job.attempts}`);
    res.json({ job: claimView(job) });
  });

  router.post('/api/agent/jobs/:id/heartbeat', async (req, res) => {
    const leaseUntil = await extendLease(db, pc, idParam(req.params.id), attemptParam(req.query.attempt), now());
    if (!leaseUntil) throw new HttpError(409, 'lease-lost');
    res.json({ leaseUntil: leaseUntil.toISOString() });
  });

  const parseResult = express.raw({ type: () => true, limit: RESULT_MAX_BYTES });
  router.post(
    '/api/agent/jobs/:id/result',
    (req, res, next) => {
      parseResult(req, res, (error?: unknown) => {
        if (!error) return next();
        const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : 400;
        next(status === 413 ? new HttpError(413, 'payload-too-large', { limit: RESULT_MAX_BYTES }) : new HttpError(400, 'invalid-body'));
      });
    },
    async (req, res) => {
      const id = idParam(req.params.id);
      const attempt = attemptParam(req.query.attempt);
      const bytes: unknown = req.body;
      const type = Buffer.isBuffer(bytes) ? sniffMediaType(bytes) : null;
      if (!Buffer.isBuffer(bytes) || !type) throw new HttpError(415, 'unsupported-media');
      if (!(await completeJob(db, files, pc, id, attempt, bytes, type, now()))) throw new HttpError(409, 'lease-lost');
      console.info('art job done', id, type, `${bytes.length} bytes`);
      res.status(204).end();
    },
  );

  const parseJson = express.json({ limit: '4kb' });
  const jsonBody: RequestHandler = (req, res, next) => {
    parseJson(req, res, (error?: unknown) => (error ? next(new HttpError(400, 'invalid-json')) : next()));
  };
  router.post('/api/agent/jobs/:id/fail', jsonBody, async (req, res) => {
    // With a middleware in front, Express types the param loosely; it is one path segment.
    const id = idParam(String(req.params.id));
    const attempt = attemptParam(req.query.attempt);
    const { error } = parseBody(FailInput, req.body);
    if (!(await failJob(db, pc, id, attempt, error, now()))) throw new HttpError(409, 'lease-lost');
    console.warn('art job failed', id, `attempt ${attempt}`, error);
    res.status(204).end();
  });

  return router;
}
