/**
 * The roadmap API, one function per call. Bodies follow apps/server/src/career/goals-schemas.ts: a new goal names
 * its kind and only that kind's criterion; a change sends only what changed (`null` clears an optional field).
 */
import { call, jsonInit } from '../api';
import { readGoal, readGoals, readMilestone, readPlan, type Goal, type GoalHorizon, type GoalIncomeField, type GoalKind, type Milestone, type MilestoneStatus, type Plan } from './roadmap-types';

export interface GoalInput {
  readonly horizon?: GoalHorizon;
  readonly targetYear?: number;
  readonly kind?: GoalKind;
  readonly title?: string;
  readonly description?: string | null;
  readonly incomeField?: GoalIncomeField;
  readonly incomeThreshold?: number;
  readonly positionTitle?: string;
  readonly skillName?: string;
  readonly skillLevel?: number;
}

export interface MilestoneInput {
  readonly title?: string;
  readonly dueOn?: string;
  readonly status?: MilestoneStatus;
  readonly note?: string | null;
}

const goalPath = (id: string): string => `/api/goals/${encodeURIComponent(id)}`;
const milestonePath = (goalId: string, id?: string): string => `${goalPath(goalId)}/milestones${id === undefined ? '' : `/${encodeURIComponent(id)}`}`;

export const listGoals = async (): Promise<Goal[]> => readGoals(await call('/api/goals'));
export const createGoal = async (input: GoalInput): Promise<Goal> => readGoal(await call('/api/goals', jsonInit('POST', input)));
export const updateGoal = async (id: string, patch: GoalInput): Promise<Goal> => readGoal(await call(goalPath(id), jsonInit('PATCH', patch)));
export const removeGoal = async (id: string): Promise<void> => {
  await call(goalPath(id), { method: 'DELETE' });
};
/** Moves an unfinished goal to next year; the reason is kept in its history. */
export const carryOverGoal = async (id: string, reason: string): Promise<Goal> => readGoal(await call(`${goalPath(id)}/carry-over`, jsonInit('POST', { reason })));

export const createMilestone = async (goalId: string, input: MilestoneInput): Promise<Milestone> =>
  readMilestone(await call(milestonePath(goalId), jsonInit('POST', input)));
export const updateMilestone = async (goalId: string, id: string, patch: MilestoneInput): Promise<Milestone> =>
  readMilestone(await call(milestonePath(goalId, id), jsonInit('PATCH', patch)));
export const removeMilestone = async (goalId: string, id: string): Promise<void> => {
  await call(milestonePath(goalId, id), { method: 'DELETE' });
};

export const getPlan = async (): Promise<Plan> => readPlan(await call('/api/plan'));
