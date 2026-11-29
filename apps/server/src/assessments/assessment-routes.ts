/**
 * The skill assessments of the signed-in account (docs/assessments.md). Assessments are written only by the person's
 * own AI over MCP (`save_assessment`); the web reads them and acts on the recommendations.
 *
 *   GET  /api/assessments                       {items}: every assessment, newest first, with its domains
 *   GET  /api/assessments/:id                   one, with points, trends and recommendations
 *   GET  /api/recommendations?status=new        {items}
 *   POST /api/recommendations/:id/accept        {recommendation, goal}: made into a roadmap goal
 *   POST /api/recommendations/:id/dismiss       {reason} → the recommendation
 *   POST /api/recommendations/:id/done          the recommendation
 *   POST /api/recommendations/:id/reopen        back to new
 */
import type { MoneyCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import express, { type RequestHandler, type Response, type Router } from 'express';
import { accountOf, requireAccount } from '../auth/auth-routes';
import type { CareerContext } from '../career/career-context';
import { found, idParam, parseBody, writeLimit } from '../career/career-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import {
  acceptRecommendation,
  dismissRecommendation,
  getAssessment,
  listAssessments,
  listRecommendations,
  markRecommendationDone,
  reopenRecommendation,
} from './assessment-repository';
import { DismissInput, RECOMMENDATION_STATUSES } from './assessment-schemas';

const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

const parseJson = express.json({ limit: '8kb' });
const jsonBody: RequestHandler = (req, res, next) => {
  parseJson(req, res, (error?: unknown) => (error ? next(new HttpError(400, 'invalid-json')) : next()));
};

export function assessmentRoutes(config: ServerConfig, db: Db, cipher: MoneyCipher): Router {
  const router = express.Router();
  router.use(['/api/assessments', '/api/recommendations'], noStore, requireAccount(config, db), writeLimit(), jsonBody);
  const contextOf = (res: Response): CareerContext => ({ db, cipher, accountId: accountOf(res.locals) });

  router.get('/api/assessments', async (_req, res) => {
    res.json({ items: await listAssessments(contextOf(res)) });
  });
  router.get('/api/assessments/:id', async (req, res) => {
    res.json(found(await getAssessment(contextOf(res), idParam(req.params.id))));
  });

  router.get('/api/recommendations', async (req, res) => {
    const status = RECOMMENDATION_STATUSES.find((s) => s === req.query.status);
    if (req.query.status !== undefined && !status) throw new HttpError(400, 'invalid-input', { field: 'status' });
    res.json({ items: await listRecommendations(contextOf(res), status) });
  });
  router.post('/api/recommendations/:id/accept', async (req, res) => {
    res.status(201).json(found(await acceptRecommendation(contextOf(res), idParam(req.params.id))));
  });
  router.post('/api/recommendations/:id/dismiss', async (req, res) => {
    const id = idParam(req.params.id);
    const { reason } = parseBody(DismissInput, req.body);
    res.json(found(await dismissRecommendation(contextOf(res), id, reason)));
  });
  router.post('/api/recommendations/:id/done', async (req, res) => {
    res.json(found(await markRecommendationDone(contextOf(res), idParam(req.params.id))));
  });
  router.post('/api/recommendations/:id/reopen', async (req, res) => {
    res.json(found(await reopenRecommendation(contextOf(res), idParam(req.params.id))));
  });
  return router;
}
