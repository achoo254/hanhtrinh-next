/**
 * The review of the public CV, for its owner signed in on the web. There is no MCP tool for any of it: an AI can
 * draft the CV, only its owner approves it. Every route answers the review as it is afterwards.
 *
 *   GET  /api/cv-review                the draft as the public would see it, its findings, the banned terms
 *   PUT  /api/cv-review/banned-terms   {bannedTerms}
 *   POST /api/cv-review/approve        {version, confirmed}: 409 `cv-changed`, `cv-blocked` or `cv-unconfirmed`
 */
import type { Db } from '@hanhtrinh/db';
import express, { type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { accountOf, requireAccount } from '../auth/auth-routes';
import type { CareerCiphers } from '../career/career-context';
import { jsonBody, noStore, parseBody, writeLimit } from '../career/career-routes';
import { getOrCreateProfile } from '../career/profile-repository';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { approveCv, getReview, setBannedTerms } from './cv-review';

const BannedTerms = z.strictObject({
  bannedTerms: z
    .array(z.string().trim().min(1).max(100))
    .max(200)
    .transform((terms) => [...new Set(terms)]),
});
const Approval = z.strictObject({ version: z.string().max(64), confirmed: z.array(z.string().max(64)).max(10_000) });

/** Reviews one account may ask for per minute, reads included: each one checks the whole CV. */
export const CV_REVIEWS_PER_MINUTE = 30;

export function cvReviewRoutes(config: ServerConfig, db: Db, ciphers: CareerCiphers): Router {
  const router = express.Router();
  const reviewLimit = rateLimit({
    windowMs: 60_000,
    limit: CV_REVIEWS_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => accountOf(res.locals),
    handler: (_req, _res, next) => next(new HttpError(429, 'too-many-requests')),
  });
  router.use('/api/cv-review', noStore, requireAccount(config, db), writeLimit(), reviewLimit, jsonBody);

  const sendReview = async (res: Response): Promise<void> => {
    const accountId = accountOf(res.locals);
    await getOrCreateProfile({ db, ...ciphers, accountId });
    res.json(await getReview(db, accountId));
  };

  router.get('/api/cv-review', async (_req, res) => sendReview(res));
  router.put('/api/cv-review/banned-terms', async (req, res) => {
    await setBannedTerms(db, accountOf(res.locals), parseBody(BannedTerms, req.body).bannedTerms);
    await sendReview(res);
  });
  router.post('/api/cv-review/approve', async (req, res) => {
    await approveCv(db, accountOf(res.locals), parseBody(Approval, req.body), new Date());
    await sendReview(res);
  });
  return router;
}
