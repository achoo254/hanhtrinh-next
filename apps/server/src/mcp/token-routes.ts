/**
 * The web page's management of personal tokens (session, same origin, `Cache-Control: no-store`):
 *
 *   GET    /api/tokens        { items: TokenInfo[] }, the live tokens, latest first
 *   POST   /api/tokens        { name, scope, money?, lifetimeDays? } → 201 { token, info }; the token itself is in no other
 *                             answer. money (default false) lets it see and change amounts; lifetimeDays is 30, 90
 *                             (default) or 365, or null for a token that never expires.
 *   DELETE /api/tokens/:id    204, revoked; 404 when the account has no such live token
 *
 * Errors: 400 `invalid-input` (with `field`) or `invalid-json`, 401 `sign-in-required`, 409 `too-many-tokens` (with
 * `limit`), 429 `too-many-writes`.
 */
import type { Db } from '@hanhtrinh/db';
import express, { type RequestHandler, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { accountOf, requireAccount } from '../auth/auth-routes';
import { parseBody } from '../career/career-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { createToken, listTokens, revokeToken, TOKEN_LIFETIMES_DAYS, TOKEN_SCOPES } from './personal-tokens';

export const TOKENS_PATH = '/api/tokens';
/** Token changes one account may make per minute. */
const TOKEN_WRITES_PER_MINUTE = 30;

export const TokenCreate = z.strictObject({
  name: z.string().trim().min(1).max(60),
  scope: z.enum(TOKEN_SCOPES),
  money: z.boolean().optional(),
  lifetimeDays: z.literal(TOKEN_LIFETIMES_DAYS).nullable().optional(),
});

const parseJson = express.json({ limit: '4kb' });
/** A malformed or oversized body is a 400/413 with a stable code, not a 500. */
const jsonBody: RequestHandler = (req, res, next) => {
  parseJson(req, res, (error?: unknown) => {
    if (!error) return next();
    const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : 400;
    next(status === 413 ? new HttpError(413, 'payload-too-large') : new HttpError(400, 'invalid-json'));
  });
};

const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

const uuid = z.uuid();

export function tokenRoutes(config: ServerConfig, db: Db): Router {
  const router = express.Router();
  const writes = rateLimit({
    windowMs: 60_000,
    limit: TOKEN_WRITES_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.method === 'GET',
    keyGenerator: (_req, res) => accountOf(res.locals),
    handler: (_req, _res, next) => next(new HttpError(429, 'too-many-writes')),
  });
  router.use(TOKENS_PATH, noStore, requireAccount(config, db), writes, jsonBody);

  router.get(TOKENS_PATH, async (_req, res) => {
    res.json({ items: await listTokens(db, accountOf(res.locals)) });
  });

  router.post(TOKENS_PATH, async (req, res) => {
    const input = parseBody(TokenCreate, req.body);
    res.status(201).json(await createToken(db, accountOf(res.locals), input, new Date()));
  });

  router.delete(`${TOKENS_PATH}/:id`, async (req, res) => {
    const id = req.params.id;
    const revoked = uuid.safeParse(id).success && (await revokeToken(db, accountOf(res.locals), id, new Date()));
    if (!revoked) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });

  return router;
}
