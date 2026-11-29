/**
 * The person's side of the artwork queue (docs/art-queue.md): their portrait, what they asked to be drawn and the
 * finished files. Every route needs a session and only reaches the signed-in account's rows and files; another
 * account's job id answers 404 like a missing one.
 *
 *   GET            /api/art                  portrait, reference, quota, recent jobs
 *   PUT|PATCH|DELETE /api/art/portrait       upload (raw image body), keep after drawing, delete
 *   POST           /api/art/jobs             {kind:"image",positionId} | {kind:"image"|"clip",year}
 *   PUT|DELETE     /api/art/ai-key           {provider:"openai"|"gemini",key} checked then stored sealed; delete
 *   POST           /api/art/uploads          multipart: `file` (JPEG/PNG/WebP ≤ 8 MB) and `positionId` or `year`
 *   GET            /api/art/files/:jobId     the picture or clip of a finished job
 */
import type { SecretCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import express, { type Request, type RequestHandler, type Response, type Router } from 'express';
import { accountOf, requireAccount } from '../auth/auth-routes';
import { idParam, parseBody, writeLimit } from '../career/career-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { isImageType, isMissing, sniffMediaType, type ArtFiles } from './art-files';
import { AiKeyInput, deleteAiKey, saveAiKey } from './ai-keys';
import { artOverview, doneJobFile, removePortrait, requestArt, savePortrait, setKeepPortrait } from './art-repository';
import { ArtRequestInput, KeepPortraitInput, PictureSubjectInput } from './art-schemas';
import { artContextFor, type ArtContext } from './art-store';
import { saveUploadedPicture } from './art-uploads';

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

/** Room for the multipart envelope around an 8 MB picture. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const parseMultipart = express.raw({ type: 'multipart/form-data', limit: PORTRAIT_MAX_BYTES + MULTIPART_OVERHEAD_BYTES });

/** The `file` and subject fields of an upload form, read with the platform's own multipart parser. */
async function uploadForm(req: Request): Promise<{ file: Buffer; subject: Record<string, string> }> {
  const body: unknown = req.body;
  const contentType = req.headers['content-type'] ?? '';
  if (!Buffer.isBuffer(body) || !contentType.startsWith('multipart/form-data')) throw new HttpError(415, 'unsupported-media');
  let form: FormData;
  try {
    form = await new Response(body, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    throw new HttpError(400, 'invalid-body');
  }
  const file = form.get('file');
  if (!(file instanceof Blob)) throw new HttpError(400, 'invalid-input', { field: 'file' });
  if (file.size > PORTRAIT_MAX_BYTES) throw new HttpError(413, 'payload-too-large', { limit: PORTRAIT_MAX_BYTES });
  const subject: Record<string, string> = {};
  for (const name of ['positionId', 'year']) {
    const value = form.get(name);
    if (typeof value === 'string' && value !== '') subject[name] = value;
  }
  return { file: Buffer.from(await file.arrayBuffer()), subject };
}

export function artRoutes(config: ServerConfig, db: Db, files: ArtFiles, secrets: SecretCipher): Router {
  const router = express.Router();
  router.use('/api/art', noStore, requireAccount(config, db), writeLimit());
  const contextOf = (res: Response): ArtContext => artContextFor(config, db, files, secrets, accountOf(res.locals));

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

  // The key never comes back: the answer is its provider, last four characters and date.
  router.put('/api/art/ai-key', jsonBody, async (req, res) => {
    const input = parseBody(AiKeyInput, req.body);
    res.json({ aiKey: await saveAiKey(contextOf(res), input, new Date()) });
  });
  router.delete('/api/art/ai-key', async (_req, res) => {
    await deleteAiKey(contextOf(res));
    res.status(204).end();
  });

  router.post(
    '/api/art/uploads',
    (req, res, next) => {
      parseMultipart(req, res, (error?: unknown) => {
        if (!error) return next();
        const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : 400;
        next(status === 413 ? new HttpError(413, 'payload-too-large', { limit: PORTRAIT_MAX_BYTES }) : new HttpError(400, 'invalid-body'));
      });
    },
    async (req, res) => {
      const { file, subject } = await uploadForm(req);
      const parsed = parseBody(PictureSubjectInput, subject);
      // The bytes decide the type, never the form's header.
      const type = sniffMediaType(file);
      if (!isImageType(type)) throw new HttpError(415, 'unsupported-media');
      res.status(201).json(await saveUploadedPicture(contextOf(res), parsed, file, type, new Date()));
    },
  );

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
