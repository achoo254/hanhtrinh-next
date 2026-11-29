/**
 * The person's side of the artwork queue (docs/art-queue.md): their portrait, what they asked to be drawn and the
 * finished files. Every route needs a session and only reaches the signed-in account's rows and files; another
 * account's job id answers 404 like a missing one.
 *
 *   GET            /api/art                  portrait, reference, quota, recent jobs
 *   PUT|PATCH|DELETE /api/art/portrait       upload (raw image body), keep after drawing, delete
 *   POST           /api/art/jobs             {kind:"image",positionId} | {kind:"image"|"clip",year}
 *   GET            /api/art/files/:jobId     the picture or clip of a finished job
 */
import type { Db } from '@hanhtrinh/db';
import express, { type RequestHandler, type Response, type Router } from 'express';
import { accountOf, requireAccount } from '../auth/auth-routes';
import { idParam, parseBody, writeLimit } from '../career/career-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { isImageType, isMissing, sniffMediaType, type ArtFiles } from './art-files';
import { artOverview, doneJobFile, removePortrait, requestArt, savePortrait, setKeepPortrait, type ArtContext } from './art-repository';
import { ArtRequestInput, KeepPortraitInput } from './art-schemas';

/** Largest portrait accepted: a phone photo, well above what the model needs. */
export const PORTRAIT_MAX_BYTES = 8 * 1024 * 1024;

const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

const parseJson = express.json({ limit: '4kb' });
const jsonBody: RequestHandler = (req, res, next) => {
  parseJson(req, res, (error?: unknown) => (error ? next(new HttpError(400, 'invalid-json')) : next()));
};

const parsePortrait = express.raw({ type: () => true, limit: PORTRAIT_MAX_BYTES });
const portraitBody: RequestHandler = (req, res, next) => {
  parsePortrait(req, res, (error?: unknown) => {
    if (!error) return next();
    const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : 400;
    next(status === 413 ? new HttpError(413, 'payload-too-large', { limit: PORTRAIT_MAX_BYTES }) : new HttpError(400, 'invalid-body'));
  });
};

export function artRoutes(config: ServerConfig, db: Db, files: ArtFiles): Router {
  const router = express.Router();
  router.use('/api/art', noStore, requireAccount(config, db), writeLimit());
  const contextOf = (res: Response): ArtContext => ({ db, files, accountId: accountOf(res.locals) });

  router.get('/api/art', async (_req, res) => {
    res.json(await artOverview(contextOf(res), new Date()));
  });

  router.put('/api/art/portrait', portraitBody, async (req, res) => {
    const bytes: unknown = req.body;
    // The bytes decide the type, never the header: what is stored is always a real JPEG, PNG or WebP.
    const type = Buffer.isBuffer(bytes) ? sniffMediaType(bytes) : null;
    if (!Buffer.isBuffer(bytes) || !isImageType(type)) throw new HttpError(415, 'unsupported-media');
    await savePortrait(contextOf(res), bytes, type, new Date());
    res.status(204).end();
  });
  router.patch('/api/art/portrait', jsonBody, async (req, res) => {
    const { keep } = parseBody(KeepPortraitInput, req.body);
    await setKeepPortrait(contextOf(res), keep, new Date());
    res.status(204).end();
  });
  router.delete('/api/art/portrait', async (_req, res) => {
    await removePortrait(contextOf(res), new Date());
    res.status(204).end();
  });

  router.post('/api/art/jobs', jsonBody, async (req, res) => {
    const input = parseBody(ArtRequestInput, req.body);
    res.status(201).json(await requestArt(contextOf(res), input, new Date()));
  });

  router.get('/api/art/files/:jobId', async (req, res) => {
    const file = await doneJobFile(contextOf(res), idParam(req.params.jobId));
    if (!file) throw new HttpError(404, 'not-found');
    // A finished file never changes (a new picture is a new job id): the browser may keep it, nobody else.
    res.set('Cache-Control', 'private, max-age=86400, immutable');
    res.type(file.mediaType);
    res.sendFile(file.path, { dotfiles: 'deny' }, (error) => {
      if (!error || res.headersSent) return;
      if (isMissing(error)) {
        res.set('Cache-Control', 'no-store').status(404).json({ error: 'not-found' });
        return;
      }
      console.error('art file read failed', error.message);
      res.set('Cache-Control', 'no-store').status(500).json({ error: 'server-error' });
    });
  });

  return router;
}
