/**
 * What anyone may read, without signing in: the public CV of a slug, its pictures, and the page `/@slug` itself.
 * The page is the SPA's index.html with its title, description, preview image and robots tag set for that CV, so a
 * link shared in a chat shows the person's name; the SPA then reads `GET /api/public/:slug`. A slug whose CV is off
 * answers exactly like one that does not exist (404), so the address reveals nothing.
 *
 *   GET /api/public/:slug                 the CV (only the sections switched on), 404 `not-found`
 *   GET /api/public/:slug/art/:jobId      a picture of a job shown on it
 *   GET /@:slug                           index.html with the CV's meta tags (404 status when not public)
 */
import { readFile } from 'node:fs/promises';
import type { Db } from '@hanhtrinh/db';
import express, { type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isMissing, type ArtFiles } from '../art/art-files';
import { SLUG_PATTERN } from '../career/schemas';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { publicCv, publicPicture, type PublicCv } from './public-cv';
import { injectHead, type PageMeta } from './public-page';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isSlug = (value: string | undefined): value is string => typeof value === 'string' && value.length <= 30 && SLUG_PATTERN.test(value);

/** A description for previews: the headline when shown, else the latest job shown, else a generic line. */
function describe(cv: PublicCv, appName: string): string {
  if (cv.headline) return cv.headline;
  const latest = cv.positions?.[0];
  if (latest) return `${latest.title} · ${latest.company}`;
  return `CV trên ${appName}`;
}

export function publicRoutes(config: ServerConfig, db: Db, files: ArtFiles, appName: string): Router {
  const router = express.Router();
  // Public and cacheable for a minute, but generous: a shared link is opened by chat previews and many visitors.
  router.use(['/api/public', '/@'], rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, handler: (_req, res) => res.status(429).json({ error: 'rate-limited' }) }));

  const robotsHeader = (res: Response, indexable: boolean): void => {
    if (!indexable) res.set('X-Robots-Tag', 'noindex, nofollow');
  };

  router.get('/api/public/:slug', async (req, res) => {
    const slug = req.params.slug;
    const cv = isSlug(slug) ? await publicCv(db, slug) : null;
    if (!cv) {
      res.set('Cache-Control', 'no-store');
      throw new HttpError(404, 'not-found');
    }
    robotsHeader(res, cv.indexable);
    // A change on the CV shows within a minute; turning it off too.
    res.set('Cache-Control', 'public, max-age=60');
    res.json(cv);
  });

  router.get('/api/public/:slug/art/:jobId', async (req, res) => {
    const { slug, jobId } = req.params;
    const picture = isSlug(slug) && UUID.test(jobId) ? await publicPicture(db, slug, jobId) : null;
    if (!picture) {
      res.set('Cache-Control', 'no-store');
      throw new HttpError(404, 'not-found');
    }
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('X-Robots-Tag', 'noindex');
    res.type(picture.mediaType);
    res.sendFile(files.resultPath(picture.accountId, jobId), { dotfiles: 'deny' }, (error) => {
      if (!error || res.headersSent) return;
      res.set('Cache-Control', 'no-store').status(isMissing(error) ? 404 : 500).json({ error: isMissing(error) ? 'not-found' : 'server-error' });
    });
  });

  let template: string | null = null;
  const indexHtml = async (): Promise<string> => {
    // Read once per process: a release restarts the server, and nginx serves the same file for every other page.
    template ??= await readFile(config.webIndexHtml, 'utf8');
    return template;
  };

  router.get('/@:slug', async (req, res) => {
    const slug = req.params.slug;
    const cv = isSlug(slug) ? await publicCv(db, slug) : null;
    const pageUrl = `${config.publicUrl}/@${isSlug(slug) ? slug : ''}`;
    const meta: PageMeta = cv
      ? {
          title: `${cv.displayName ?? cv.slug} · ${appName}`,
          description: describe(cv, appName),
          url: pageUrl,
          image: cv.heroUrl ? `${config.publicUrl}${cv.heroUrl}` : null,
          indexable: cv.indexable,
        }
      : { title: appName, description: null, url: pageUrl, image: null, indexable: false };
    robotsHeader(res, meta.indexable);
    res.set('Cache-Control', 'no-cache');
    res.status(cv ? 200 : 404).type('html').send(injectHead(await indexHtml(), meta));
  });

  return router;
}
