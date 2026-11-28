/**
 * REST for the roadmap, mounted inside the career router (its CAREER_PATHS list these prefixes), so the same session,
 * no-store, write rate limit and JSON body rules apply.
 * Goals come back with `progress` (0–1), `achieved`, `canCarryOver`, their milestones and carry-over history. Errors
 * as in career-routes.ts, plus 409 `goal-achieved` / `goal-not-due` from a carry-over.
 *
 *   GET|POST         /api/goals                        GET|PATCH|DELETE /api/goals/:id
 *   GET|POST         /api/goals/:id/milestones         PATCH|DELETE     /api/goals/:id/milestones/:milestoneId
 *   POST             /api/goals/:id/carry-over         { reason }
 *   GET              /api/plan                         this year's goals and milestones due in 30 days
 */
import type { Router } from 'express';
import { HttpError } from '../http-error';
import { found, idParam, parseBody, type ContextOf } from './career-routes';
import { createMilestone, listMilestones, removeMilestone, updateMilestone } from './goals-milestones-repository';
import { planProgress } from './goals-plan';
import { carryOverGoal, createGoal, getGoal, listGoals, removeGoal, updateGoal } from './goals-repository';
import { CarryOverInput, GoalCreate, GoalPatch, MilestoneCreate, MilestonePatch } from './goals-schemas';

export function goalsRoutes(router: Router, contextOf: ContextOf): void {
  router.get('/api/goals', async (_req, res) => {
    res.json({ items: await listGoals(contextOf(res)) });
  });
  router.post('/api/goals', async (req, res) => {
    const input = parseBody(GoalCreate, req.body);
    res.status(201).json(await createGoal(contextOf(res), input));
  });
  router.get('/api/goals/:id', async (req, res) => {
    res.json(found(await getGoal(contextOf(res), idParam(req.params.id))));
  });
  router.patch('/api/goals/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const patch = parseBody(GoalPatch, req.body);
    res.json(found(await updateGoal(contextOf(res), id, patch)));
  });
  router.delete('/api/goals/:id', async (req, res) => {
    if (!(await removeGoal(contextOf(res), idParam(req.params.id)))) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });
  router.post('/api/goals/:id/carry-over', async (req, res) => {
    const id = idParam(req.params.id);
    const input = parseBody(CarryOverInput, req.body);
    res.json(found(await carryOverGoal(contextOf(res), id, input)));
  });

  router.get('/api/goals/:id/milestones', async (req, res) => {
    res.json({ items: found(await listMilestones(contextOf(res), idParam(req.params.id))) });
  });
  router.post('/api/goals/:id/milestones', async (req, res) => {
    const goalId = idParam(req.params.id);
    const input = parseBody(MilestoneCreate, req.body);
    res.status(201).json(found(await createMilestone(contextOf(res), goalId, input)));
  });
  router.patch('/api/goals/:id/milestones/:milestoneId', async (req, res) => {
    const goalId = idParam(req.params.id);
    const id = idParam(req.params.milestoneId);
    const patch = parseBody(MilestonePatch, req.body);
    res.json(found(await updateMilestone(contextOf(res), goalId, id, patch)));
  });
  router.delete('/api/goals/:id/milestones/:milestoneId', async (req, res) => {
    if (!(await removeMilestone(contextOf(res), idParam(req.params.id), idParam(req.params.milestoneId)))) throw new HttpError(404, 'not-found');
    res.status(204).end();
  });

  router.get('/api/plan', async (_req, res) => {
    res.json(await planProgress(contextOf(res)));
  });
}
