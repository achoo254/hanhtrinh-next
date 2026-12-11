/**
 * REST for the career data of the signed-in account. Every route needs a session, answers `Cache-Control: no-store`
 * and goes through the owner-scoped repositories. Another account's id answers 404 exactly like a missing one, so ids
 * reveal nothing. Errors: 400 `invalid-input` (with the first offending `field`) or `invalid-json`, 401
 * `sign-in-required`, 404 `not-found` / `position-not-found` / `work-item-not-found`, 409 `slug-taken` or `too-many-records` (with `limit`) or `year-exists`,
 * `cv-not-approved` (the CV turned on before it was approved), `work-item-not-done` / `work-item-no-position` /
 * `work-item-promoted` (promote), 413 `payload-too-large`, 429 `too-many-writes` (more than CAREER_WRITES_PER_MINUTE writes of one account).
 * Income years and salary changes with an amount that cannot be decrypted carry `unreadable: true`, that amount null.
 *
 *   GET|PUT          /api/profile
 *   GET|POST         /api/positions                         GET|PATCH|DELETE /api/positions/:id
 *   GET|POST         /api/positions/:id/achievements        PATCH|DELETE     /api/positions/:id/achievements/:achievementId
 *   GET              /api/income-years                      GET|PUT|DELETE   /api/income-years/:year
 *   GET|POST         /api/salary-changes                    GET|PATCH|DELETE /api/salary-changes/:id
 *   GET|POST         /api/skills                            GET|PATCH|DELETE /api/skills/:id
 *   GET|POST         /api/certifications                    GET|PATCH|DELETE /api/certifications/:id
 *   GET|POST         /api/journal                           GET|PATCH|DELETE /api/journal/:id
 *   GET|POST         /api/work-items                        GET|PATCH|DELETE /api/work-items/:id
 *   POST             /api/work-items/:id/promote            (a finished item becomes a project or achievement of its job)
 *   GET|POST         /api/work-time                         GET|PATCH|DELETE /api/work-time/:id   (time spent; GET: the last year)
 *   GET|POST         /api/work-follow-ups                   GET|PATCH|DELETE /api/work-follow-ups/:id
 *   GET|PUT          /api/work-sync-settings                (how time is logged from Claude Code sessions)
 *   GET              /api/summary
 * The roadmap (/api/goals, /api/plan) is in goals-routes.ts, mounted on the same router.
 */
import type { Db } from '@hanhtrinh/db';
import express, { type RequestHandler, type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { accountOf, requireAccount } from '../auth/auth-routes';
import type { ServerConfig } from '../config';
import { HttpError } from '../http-error';
import type { CareerCiphers, CareerCollection, CareerContext } from './career-context';
import { careerSummary } from './career-summary';
import { goalsRoutes } from './goals-routes';
import { createIncomeYear, getIncomeYear, listIncomeYears, removeIncomeYear, salaryChangesRepository, upsertIncomeYear } from './income-repository';
import { createAchievement, listAchievements, positionsRepository, removeAchievement, updateAchievement } from './positions-repository';
import { getOrCreateProfile, updateProfile } from './profile-repository';
import { certificationsRepository, journalRepository, skillsRepository } from './records-repository';
import { promoteWorkItem, workItemsRepository } from './work-items-repository';
import { getWorkSyncSettings, updateWorkSyncSettings } from './work-sync-settings';
import { workFollowUpsRepository, workTimeRepository } from './work-tracking-repository';
import {
  AchievementCreate,
  AchievementPatch,
  careerYear,
  CertificationCreate,
  CertificationPatch,
  IncomeYearUpsert,
  JournalCreate,
  JournalPatch,
  PositionCreate,
  PositionPatch,
  ProfileUpdate,
  SalaryChangeCreate,
  SalaryChangePatch,
  SkillCreate,
  SkillPatch,
  WorkFollowUpCreate,
  WorkFollowUpPatch,
  WorkItemCreate,
  WorkItemPatch,
  WorkItemPromote,
  WorkSyncUpdate,
  WorkTimeCreate,
  WorkTimePatch,
} from './schemas';

/** Path prefixes of the career API: session, no-store and JSON bodies apply to exactly these. */
export const CAREER_PATHS = [
  '/api/profile',
  '/api/positions',
  '/api/income-years',
  '/api/salary-changes',
  '/api/skills',
  '/api/certifications',
  '/api/journal',
  '/api/work-items',
  '/api/work-time',
  '/api/work-follow-ups',
  '/api/work-sync-settings',
  '/api/summary',
  '/api/goals',
  '/api/plan',
] as const;

/** Career data is personal (income above all): never kept by a browser or proxy cache, errors included. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

/** Writes (POST, PUT, PATCH, DELETE) one account may make per minute: far above typing, below a runaway loop. */
export const CAREER_WRITES_PER_MINUTE = 120;
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Counts writes per account (after the session check), so people behind one address do not share a budget. */
export function writeLimit(): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: CAREER_WRITES_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => !WRITE_METHODS.has(req.method),
    keyGenerator: (_req, res) => accountOf(res.locals),
    handler: (_req, _res, next) => next(new HttpError(429, 'too-many-writes')),
  });
}

const parseJson = express.json({ limit: '64kb' });
/** JSON bodies; a malformed or oversized one is a client error with a stable code, not a 500. */
export const jsonBody: RequestHandler = (req, res, next) => {
  parseJson(req, res, (error?: unknown) => {
    if (!error) return next();
    const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : 400;
    next(status === 413 ? new HttpError(413, 'payload-too-large') : new HttpError(400, 'invalid-json'));
  });
};

/** A valid body or 400 naming the first offending field. */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new HttpError(400, 'invalid-input', { field: issue && issue.path.length > 0 ? issue.path.join('.') : '' });
}

const uuid = z.uuid();
/** A path id; anything that is not a uuid cannot name a record, so it answers 404 like a missing one. */
export function idParam(value: string | undefined): string {
  if (!uuid.safeParse(value).success || value === undefined) throw new HttpError(404, 'not-found');
  return value;
}

function yearParam(value: string | undefined): number {
  const year = careerYear.safeParse(/^\d{4}$/.test(value ?? '') ? Number(value) : Number.NaN);
  if (!year.success) throw new HttpError(404, 'not-found');
  return year.data;
}

export function found<T>(item: T | null): T {
  if (item === null) throw new HttpError(404, 'not-found');
  return item;
}

export type ContextOf = (res: Response) => CareerContext;

/** List, read, create, change and delete for a collection addressed by id. */
function collectionRoutes<C, P, T>(
  router: Router,
  path: string,
  schemas: { readonly create: z.ZodType<C>; readonly patch: z.ZodType<P> },
  repository: CareerCollection<C, P, T>,
  contextOf: ContextOf,
): void {
  router.get(path, async (_req, res) => {
    res.json({ items: await repository.list(contextOf(res)) });
  });
  router.post(path, async (req, res) => {
    const input = parseBody(schemas.create, req.body);
    res.status(201).json(await repository.create(contextOf(res), input));
  });
  router.get(`${path}/:id`, async (req, res) => {
    res.json(found(await repository.get(contextOf(res), idParam(req.params.id))));
  });
  router.patch(`${path}/:id`, async (req, res) => {
    const id = idParam(req.params.id);
    const patch = parseBody(schemas.patch, req.body);
    res.json(found(await repository.update(contextOf(res), id, patch)));
  });
  router.delete(`${path}/:id`, async (req, res) => {
    if (!(await repository.remove(contextOf(res), idParam(req.params.id)))) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });
}

export function careerRoutes(config: ServerConfig, db: Db, ciphers: CareerCiphers): Router {
  const router = express.Router();
  router.use([...CAREER_PATHS], noStore, requireAccount(config, db), writeLimit(), jsonBody);
  const contextOf: ContextOf = (res) => ({ db, ...ciphers, accountId: accountOf(res.locals) });

  router.get('/api/profile', async (_req, res) => {
    res.json(await getOrCreateProfile(contextOf(res)));
  });
  router.put('/api/profile', async (req, res) => {
    const patch = parseBody(ProfileUpdate, req.body);
    res.json(await updateProfile(contextOf(res), patch));
  });

  collectionRoutes(router, '/api/positions', { create: PositionCreate, patch: PositionPatch }, positionsRepository, contextOf);
  router.get('/api/positions/:id/achievements', async (req, res) => {
    res.json({ items: found(await listAchievements(contextOf(res), idParam(req.params.id))) });
  });
  router.post('/api/positions/:id/achievements', async (req, res) => {
    const positionId = idParam(req.params.id);
    const input = parseBody(AchievementCreate, req.body);
    res.status(201).json(found(await createAchievement(contextOf(res), positionId, input)));
  });
  router.patch('/api/positions/:id/achievements/:achievementId', async (req, res) => {
    const positionId = idParam(req.params.id);
    const id = idParam(req.params.achievementId);
    const patch = parseBody(AchievementPatch, req.body);
    res.json(found(await updateAchievement(contextOf(res), positionId, id, patch)));
  });
  router.delete('/api/positions/:id/achievements/:achievementId', async (req, res) => {
    const removed = await removeAchievement(contextOf(res), idParam(req.params.id), idParam(req.params.achievementId));
    if (!removed) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });

  router.get('/api/income-years', async (_req, res) => {
    res.json({ items: await listIncomeYears(contextOf(res)) });
  });
  router.get('/api/income-years/:year', async (req, res) => {
    res.json(found(await getIncomeYear(contextOf(res), yearParam(req.params.year))));
  });
  // `?create=1`: add a new year only, 409 `year-exists` instead of merging into a year already recorded.
  router.put('/api/income-years/:year', async (req, res) => {
    const year = yearParam(req.params.year);
    const input = parseBody(IncomeYearUpsert, req.body);
    const save = req.query.create === '1' ? createIncomeYear : upsertIncomeYear;
    res.json(await save(contextOf(res), year, input));
  });
  router.delete('/api/income-years/:year', async (req, res) => {
    if (!(await removeIncomeYear(contextOf(res), yearParam(req.params.year)))) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });

  collectionRoutes(router, '/api/salary-changes', { create: SalaryChangeCreate, patch: SalaryChangePatch }, salaryChangesRepository, contextOf);
  collectionRoutes(router, '/api/skills', { create: SkillCreate, patch: SkillPatch }, skillsRepository, contextOf);
  collectionRoutes(router, '/api/certifications', { create: CertificationCreate, patch: CertificationPatch }, certificationsRepository, contextOf);
  collectionRoutes(router, '/api/journal', { create: JournalCreate, patch: JournalPatch }, journalRepository, contextOf);
  collectionRoutes(router, '/api/work-items', { create: WorkItemCreate, patch: WorkItemPatch }, workItemsRepository, contextOf);
  router.post('/api/work-items/:id/promote', async (req, res) => {
    const id = idParam(req.params.id);
    const input = parseBody(WorkItemPromote, req.body);
    res.status(201).json(found(await promoteWorkItem(contextOf(res), id, input)));
  });
  collectionRoutes(router, '/api/work-time', { create: WorkTimeCreate, patch: WorkTimePatch }, workTimeRepository, contextOf);
  collectionRoutes(router, '/api/work-follow-ups', { create: WorkFollowUpCreate, patch: WorkFollowUpPatch }, workFollowUpsRepository, contextOf);
  router.get('/api/work-sync-settings', async (_req, res) => {
    res.json(await getWorkSyncSettings(contextOf(res)));
  });
  router.put('/api/work-sync-settings', async (req, res) => {
    const patch = parseBody(WorkSyncUpdate, req.body);
    res.json(await updateWorkSyncSettings(contextOf(res), patch));
  });

  router.get('/api/summary', async (_req, res) => {
    res.json(await careerSummary(contextOf(res)));
  });
  goalsRoutes(router, contextOf);

  return router;
}
