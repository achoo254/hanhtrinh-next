/**
 * The roadmap as the API sends it (apps/server/src/career/goals-routes.ts), read defensively: a body without the
 * expected shape is an ApiError `malformed`, not a crash in a component. An income goal's threshold is whole VND; one
 * the server could not decrypt is null with `unreadable: true`.
 */
import { ApiError } from '../api';

export const GOAL_HORIZONS = [1, 3, 5] as const;
export type GoalHorizon = (typeof GOAL_HORIZONS)[number];
export const GOAL_KINDS = ['income', 'position', 'skill', 'other'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];
export const GOAL_INCOME_FIELDS = ['net', 'gross'] as const;
export type GoalIncomeField = (typeof GOAL_INCOME_FIELDS)[number];
export const MILESTONE_STATUSES = ['todo', 'done', 'dropped'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export interface Milestone {
  readonly id: string;
  readonly goalId: string;
  readonly title: string;
  /** YYYY-MM-DD. */
  readonly dueOn: string;
  readonly status: MilestoneStatus;
  readonly note: string | null;
}

export interface CarryOver {
  readonly id: string;
  readonly fromYear: number;
  readonly toYear: number;
  readonly reason: string;
}

export interface Goal {
  readonly id: string;
  readonly horizon: GoalHorizon;
  readonly targetYear: number;
  readonly kind: GoalKind;
  readonly title: string;
  readonly description: string | null;
  readonly incomeField: GoalIncomeField | null;
  readonly incomeThreshold: number | null;
  readonly positionTitle: string | null;
  readonly skillName: string | null;
  readonly skillLevel: number | null;
  readonly unreadable: boolean;
  readonly milestones: readonly Milestone[];
  readonly carryOvers: readonly CarryOver[];
  /** 0 to 1. */
  readonly progress: number;
  readonly achieved: boolean;
  readonly canCarryOver: boolean;
}

export interface UpcomingMilestone extends Milestone {
  readonly goalTitle: string;
}

export interface Plan {
  readonly today: string;
  readonly year: number;
  readonly thisYear: readonly Goal[];
  readonly upcoming: readonly UpcomingMilestone[];
  readonly goalCount: number;
  readonly achievedCount: number;
}

type Rec = Readonly<Record<string, unknown>>;

function malformed(what: string): never {
  throw new ApiError(0, 'malformed', { what });
}

function record(value: unknown, what: string): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return malformed(what);
  // Checked just above: a non-null, non-array object, read only through the typed readers below.
  return value as Rec;
}

function str(o: Rec, key: string): string {
  const value = o[key];
  return typeof value === 'string' ? value : malformed(key);
}

function strOrNull(o: Rec, key: string): string | null {
  const value = o[key];
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : malformed(key);
}

function int(o: Rec, key: string): number {
  const value = o[key];
  return typeof value === 'number' && Number.isInteger(value) ? value : malformed(key);
}

function intOrNull(o: Rec, key: string): number | null {
  const value = o[key];
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isInteger(value) ? value : malformed(key);
}

function oneOf<T extends string | number>(o: Rec, key: string, allowed: readonly T[]): T {
  const value = o[key];
  return allowed.find((option) => option === value) ?? malformed(key);
}

function array(o: Rec, key: string): readonly unknown[] {
  const value = o[key];
  return Array.isArray(value) ? value : malformed(key);
}

export function readMilestone(value: unknown): Milestone {
  const o = record(value, 'milestone');
  return { id: str(o, 'id'), goalId: str(o, 'goalId'), title: str(o, 'title'), dueOn: str(o, 'dueOn'), status: oneOf(o, 'status', MILESTONE_STATUSES), note: strOrNull(o, 'note') };
}

function readCarryOver(value: unknown): CarryOver {
  const o = record(value, 'carry-over');
  return { id: str(o, 'id'), fromYear: int(o, 'fromYear'), toYear: int(o, 'toYear'), reason: str(o, 'reason') };
}

export function readGoal(value: unknown): Goal {
  const o = record(value, 'goal');
  const progress = o.progress;
  const incomeField = o.incomeField;
  return {
    id: str(o, 'id'),
    horizon: oneOf(o, 'horizon', GOAL_HORIZONS),
    targetYear: int(o, 'targetYear'),
    kind: oneOf(o, 'kind', GOAL_KINDS),
    title: str(o, 'title'),
    description: strOrNull(o, 'description'),
    incomeField: incomeField === null || incomeField === undefined ? null : oneOf(o, 'incomeField', GOAL_INCOME_FIELDS),
    incomeThreshold: intOrNull(o, 'incomeThreshold'),
    positionTitle: strOrNull(o, 'positionTitle'),
    skillName: strOrNull(o, 'skillName'),
    skillLevel: intOrNull(o, 'skillLevel'),
    unreadable: o.unreadable === true,
    milestones: array(o, 'milestones').map(readMilestone),
    carryOvers: array(o, 'carryOvers').map(readCarryOver),
    progress: typeof progress === 'number' && progress >= 0 && progress <= 1 ? progress : malformed('progress'),
    achieved: o.achieved === true,
    canCarryOver: o.canCarryOver === true,
  };
}

export function readGoals(value: unknown): Goal[] {
  return array(record(value, 'list'), 'items').map(readGoal);
}

export function readPlan(value: unknown): Plan {
  const o = record(value, 'plan');
  return {
    today: str(o, 'today'),
    year: int(o, 'year'),
    thisYear: array(o, 'thisYear').map(readGoal),
    upcoming: array(o, 'upcoming').map((item) => ({ ...readMilestone(item), goalTitle: str(record(item, 'milestone'), 'goalTitle') })),
    goalCount: int(o, 'goalCount'),
    achievedCount: int(o, 'achievedCount'),
  };
}
