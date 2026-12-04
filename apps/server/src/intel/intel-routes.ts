/**
 * The security news of the signed-in account (docs/intel.md). The news arrives only from the owner's machine over MCP
 * (`add_intel_items`); the web reads it, marks it read and removes it.
 *
 *   GET    /api/intel?band=hot|digest&category=own|trend&unread=1    {items}, most recently mentioned first
 *   POST   /api/intel/read                                           every unread item read
 *   POST   /api/intel/:id/read                                       one item read
 *   DELETE /api/intel/:id                                            remove one
 */
import type { Db } from '@hanhtrinh/db';
import { INTEL_BANDS, INTEL_CATEGORIES } from '@hanhtrinh/db';
import express, { type RequestHandler, type Response, type Router } from 'express';
import { accountOf, requireAccount } from '../auth/auth-routes';
import type { CareerCiphers, CareerContext } from '../career/career-context';
import { idParam, writeLimit } from '../career/career-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { listIntel, markRead, removeIntel } from './intel-repository';

const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

function oneOf<T extends string>(allowed: readonly T[], value: unknown, field: string): T | undefined {
  if (value === undefined) return undefined;
  const found = allowed.find((a) => a === value);
  if (!found) throw new HttpError(400, 'invalid-input', { field });
  return found;
}

export function intelRoutes(config: ServerConfig, db: Db, ciphers: CareerCiphers): Router {
  const router = express.Router();
  router.use('/api/intel', noStore, requireAccount(config, db), writeLimit());
  const contextOf = (res: Response): CareerContext => ({ db, ...ciphers, accountId: accountOf(res.locals) });

  router.get('/api/intel', async (req, res) => {
    const band = oneOf(INTEL_BANDS, req.query.band, 'band');
    const category = oneOf(INTEL_CATEGORIES, req.query.category, 'category');
    res.json({ items: await listIntel(contextOf(res), { ...(band ? { band } : {}), ...(category ? { category } : {}), unreadOnly: req.query.unread === '1' }) });
  });
  router.post('/api/intel/read', async (_req, res) => {
    await markRead(db, accountOf(res.locals), null, new Date());
    res.status(204).end();
  });
  router.post('/api/intel/:id/read', async (req, res) => {
    if (!(await markRead(db, accountOf(res.locals), idParam(req.params.id), new Date()))) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });
  router.delete('/api/intel/:id', async (req, res) => {
    if (!(await removeIntel(db, accountOf(res.locals), idParam(req.params.id)))) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });
  return router;
}
