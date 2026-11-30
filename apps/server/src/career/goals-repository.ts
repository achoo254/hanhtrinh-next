/**
 * Goals of the roadmap, each with its milestones, carry-over history and progress worked out from the account's own
 * records (goal-progress.ts). Every query is scoped to `ctx.accountId`: another account's id answers null / false
 * exactly like a missing one. An income goal's threshold is encrypted like every amount, bound to the goal's id; one
 * that cannot be decrypted comes back null with `unreadable: true` and counts as no progress.
 *
 * Entry points for the REST routes and the MCP tools:
 *   listGoals(ctx, now)                 all goals with progress, by horizon then target year
 *   getGoal(ctx, id, now)               one goal with progress, or null
 *   createGoal(ctx, input, now)         a new goal (409 too-many-records past the cap)
 *   updateGoal(ctx, id, patch, now)     merged with the stored goal and checked whole when the criterion changes
 *   removeGoal(ctx, id)                 its milestones and history go with it
 *   carryOverGoal(ctx, id, input, now)  moves an unfinished, due goal to the next year and records why
 * `now` decides the current year in Asia/Saigon (whether a goal may be carried over); it defaults to the clock.
 */
import { randomUUID } from 'node:crypto';
import { goalCarryOvers, goals, milestones, positions, skills } from '@hanhtrinh/db';
import { and, asc, eq, getTableColumns } from 'drizzle-orm';
import { HttpError } from '../http-error';
import { ensureRoomFor, ownedRow, RECORD_CAP, sealedRowId, type CareerContext } from './career-context';
import { canCarryOver, computeGoalProgress, saigonToday, type GoalProgressData } from './goal-progress';
import {
  GOAL_CRITERION_FIELDS,
  GoalCreate,
  type CarryOverInput,
  type GoalHorizon,
  type GoalIncomeField,
  type GoalKind,
  type GoalPatch,
  type MilestoneStatus,
} from './goals-schemas';
import { listIncomeYears, openAmount } from './income-repository';

const { accountId: _milestoneOwner, ...milestoneColumns } = getTableColumns(milestones);
const { accountId: _carryOverOwner, ...carryOverColumns } = getTableColumns(goalCarryOvers);

export type Milestone = Omit<typeof milestones.$inferSelect, 'accountId' | 'status'> & { readonly status: MilestoneStatus };
export type CarryOver = Omit<typeof goalCarryOvers.$inferSelect, 'accountId'>;

export interface Goal {
  readonly id: string;
  readonly horizon: GoalHorizon;
  readonly targetYear: number;
  readonly kind: GoalKind;
  readonly title: string;
  readonly description: string | null;
  readonly incomeField: GoalIncomeField | null;
  /** Whole VND; null when not an income goal, or `unreadable`. */
  readonly incomeThreshold: number | null;
  readonly positionTitle: string | null;
  readonly skillName: string | null;
  readonly skillLevel: number | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  /** Present, and true, only when the threshold could not be decrypted. */
  readonly unreadable?: true;
  /** By due date. */
  readonly milestones: readonly Milestone[];
  /** Oldest first. */
  readonly carryOvers: readonly CarryOver[];
  /** From 0 to 1, worked out from the account's records. */
  readonly progress: number;
  readonly achieved: boolean;
  /** Not reached and its target year is this year or past: "move to next year" is offered. */
  readonly canCarryOver: boolean;
}

type GoalRow = typeof goals.$inferSelect;

/** A milestone row as the API shows it (no account id). */
export function asMilestone(row: Omit<typeof milestones.$inferSelect, 'accountId'>): Milestone {
  const { id, goalId, title, dueOn, status, note, createdAt, updatedAt } = row;
  // `status` comes from a column the database CHECKs against MILESTONE_STATUSES.
  return { id, goalId, title, dueOn, status: status as MilestoneStatus, note, createdAt, updatedAt };
}

const thresholdField = (id: string) => ({ table: 'goals', column: 'income_threshold', row: sealedRowId(id) });

/** Whether `id` is one of the account's goals. */
export async function ownsGoal({ db, accountId }: CareerContext, id: string): Promise<boolean> {
  const [row] = await db.select({ id: goals.id }).from(goals).where(ownedRow(goals, accountId, id));
  return row !== undefined;
}

/** The records progress is measured on, read once for all goals. */
async function progressData(ctx: CareerContext): Promise<GoalProgressData> {
  const [years, jobs, skillRows] = await Promise.all([
    listIncomeYears(ctx),
    ctx.db.select({ title: positions.title, startDate: positions.startDate }).from(positions).where(eq(positions.accountId, ctx.accountId)),
    ctx.db.select({ name: skills.name, level: skills.level }).from(skills).where(eq(skills.accountId, ctx.accountId)),
  ]);
  return { incomeYears: years.map((y) => ({ year: y.year, net: y.netActual, gross: y.grossActual })), positions: jobs, skills: skillRows };
}

/** Milestones and carry-overs of the account (or of one goal), grouped by goal. */
async function childrenOf(ctx: CareerContext, goalId?: string) {
  const milestoneScope = goalId === undefined ? eq(milestones.accountId, ctx.accountId) : and(eq(milestones.accountId, ctx.accountId), eq(milestones.goalId, goalId));
  const carryScope = goalId === undefined ? eq(goalCarryOvers.accountId, ctx.accountId) : and(eq(goalCarryOvers.accountId, ctx.accountId), eq(goalCarryOvers.goalId, goalId));
  const [milestoneRows, carryRows] = await Promise.all([
    ctx.db.select(milestoneColumns).from(milestones).where(milestoneScope).orderBy(asc(milestones.dueOn), asc(milestones.createdAt)),
    ctx.db.select(carryOverColumns).from(goalCarryOvers).where(carryScope).orderBy(asc(goalCarryOvers.createdAt)),
  ]);
  return {
    milestonesOf: (id: string): Milestone[] => milestoneRows.filter((m) => m.goalId === id).map(asMilestone),
    carryOversOf: (id: string): CarryOver[] => carryRows.filter((c) => c.goalId === id),
  };
}

function openGoal(
  ctx: CareerContext,
  row: GoalRow,
  children: { readonly milestones: readonly Milestone[]; readonly carryOvers: readonly CarryOver[] },
  data: GoalProgressData,
  currentYear: number,
): Goal {
  const opened = row.incomeThreshold === null ? null : openAmount(ctx, thresholdField(row.id), row.incomeThreshold);
  const incomeThreshold = opened === null || opened === 'unreadable' ? null : opened.amount;
  // Values come from columns the database CHECKs against these same lists.
  const goal = {
    id: row.id,
    horizon: row.horizon as GoalHorizon,
    targetYear: row.targetYear,
    kind: row.kind as GoalKind,
    title: row.title,
    description: row.description,
    incomeField: row.incomeField as GoalIncomeField | null,
    incomeThreshold,
    positionTitle: row.positionTitle,
    skillName: row.skillName,
    skillLevel: row.skillLevel,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(opened === 'unreadable' ? { unreadable: true as const } : {}),
    ...children,
  };
  const progress = computeGoalProgress(goal, data);
  return { ...goal, ...progress, canCarryOver: canCarryOver(goal, progress, currentYear) };
}

const yearOf = (now: Date): number => Number(saigonToday(now).slice(0, 4));

/** Goals by horizon, then target year, then when they were added. */
export async function listGoals(ctx: CareerContext, now: Date = new Date()): Promise<Goal[]> {
  const [rows, children, data] = await Promise.all([
    ctx.db.select().from(goals).where(eq(goals.accountId, ctx.accountId)).orderBy(asc(goals.horizon), asc(goals.targetYear), asc(goals.createdAt)),
    childrenOf(ctx),
    progressData(ctx),
  ]);
  const year = yearOf(now);
  return rows.map((row) => openGoal(ctx, row, { milestones: children.milestonesOf(row.id), carryOvers: children.carryOversOf(row.id) }, data, year));
}

export async function getGoal(ctx: CareerContext, id: string, now: Date = new Date()): Promise<Goal | null> {
  const [row] = await ctx.db.select().from(goals).where(ownedRow(goals, ctx.accountId, id));
  if (!row) return null;
  const [children, data] = await Promise.all([childrenOf(ctx, id), progressData(ctx)]);
  return openGoal(ctx, row, { milestones: children.milestonesOf(id), carryOvers: children.carryOversOf(id) }, data, yearOf(now));
}

/** The criterion columns of a checked goal: the fields of its kind set, every other kind's cleared. */
function criterionColumns(ctx: CareerContext, id: string, input: GoalCreate) {
  return {
    kind: input.kind,
    incomeField: input.kind === 'income' ? input.incomeField : null,
    incomeThreshold: input.kind === 'income' ? ctx.cipher.encrypt(ctx.accountId, thresholdField(id), input.incomeThreshold) : null,
    positionTitle: input.kind === 'position' ? input.positionTitle : null,
    skillName: input.kind === 'skill' ? input.skillName : null,
    skillLevel: input.kind === 'skill' ? input.skillLevel : null,
  };
}

export async function createGoal(ctx: CareerContext, input: GoalCreate, now: Date = new Date()): Promise<Goal> {
  await ensureRoomFor(ctx, goals, RECORD_CAP);
  // The id is made here: the threshold's ciphertext is bound to it.
  const id = randomUUID();
  const stamp = new Date();
  await ctx.db.insert(goals).values({
    id,
    accountId: ctx.accountId,
    horizon: input.horizon,
    targetYear: input.targetYear,
    title: input.title,
    description: input.description ?? null,
    ...criterionColumns(ctx, id, input),
    createdAt: stamp,
    updatedAt: stamp,
  });
  const goal = await getGoal(ctx, id, now);
  if (!goal) throw new Error('goal insert left no row');
  return goal;
}

/** A goal and a patch as one goal to check against GoalCreate: the merged kind's criterion fields only. */
function mergedGoal(current: Goal, patch: GoalPatch): Record<string, unknown> {
  const kind = patch.kind ?? current.kind;
  const pick = <K extends (typeof GOAL_CRITERION_FIELDS)[number]>(key: K) => (patch[key] === undefined ? current[key] : patch[key]);
  const base = {
    horizon: patch.horizon ?? current.horizon,
    targetYear: patch.targetYear ?? current.targetYear,
    title: patch.title ?? current.title,
    description: patch.description === undefined ? current.description : patch.description,
    kind,
  };
  switch (kind) {
    case 'income':
      return { ...base, incomeField: pick('incomeField'), incomeThreshold: pick('incomeThreshold') };
    case 'position':
      return { ...base, positionTitle: pick('positionTitle') };
    case 'skill':
      return { ...base, skillName: pick('skillName'), skillLevel: pick('skillLevel') };
    case 'other':
      return base;
  }
}

/**
 * Changes a goal. A patch of plain fields (horizon, target year, title, description) leaves the criterion as stored,
 * even an unreadable threshold. A patch touching the criterion is merged with the stored goal and checked whole: an
 * income goal whose threshold cannot be read needs a new one (400 `invalid-input`, field `incomeThreshold`).
 */
export async function updateGoal(ctx: CareerContext, id: string, patch: GoalPatch, now: Date = new Date()): Promise<Goal | null> {
  const current = await getGoal(ctx, id, now);
  if (!current) return null;
  const touchesCriterion = GOAL_CRITERION_FIELDS.some((key) => patch[key] !== undefined);
  let criterion = {};
  if (touchesCriterion) {
    const checked = GoalCreate.safeParse(mergedGoal(current, patch));
    if (!checked.success) {
      const issue = checked.error.issues[0];
      throw new HttpError(400, 'invalid-input', { field: issue && issue.path.length > 0 ? issue.path.join('.') : '' });
    }
    criterion = criterionColumns(ctx, id, checked.data);
  }
  const { horizon, targetYear, title, description } = patch;
  await ctx.db
    .update(goals)
    .set({
      ...(horizon === undefined ? {} : { horizon }),
      ...(targetYear === undefined ? {} : { targetYear }),
      ...(title === undefined ? {} : { title }),
      ...(description === undefined ? {} : { description }),
      ...criterion,
      updatedAt: new Date(),
    })
    .where(ownedRow(goals, ctx.accountId, id));
  return getGoal(ctx, id, now);
}

export async function removeGoal(ctx: CareerContext, id: string): Promise<boolean> {
  const gone = await ctx.db.delete(goals).where(ownedRow(goals, ctx.accountId, id)).returning({ id: goals.id });
  return gone.length > 0;
}

/**
 * Moves an unfinished goal whose target year is this year or past to the year after, recording the move and its
 * reason in one transaction. 409 `goal-achieved` when it is already reached, 409 `goal-not-due` when its target year
 * is still ahead; null when the goal is not the account's.
 */
export async function carryOverGoal(ctx: CareerContext, id: string, input: CarryOverInput, now: Date = new Date()): Promise<Goal | null> {
  const goal = await getGoal(ctx, id, now);
  if (!goal) return null;
  if (goal.achieved) throw new HttpError(409, 'goal-achieved');
  if (!goal.canCarryOver) throw new HttpError(409, 'goal-not-due');
  await ensureRoomFor(ctx, goalCarryOvers, RECORD_CAP);
  const fromYear = goal.targetYear;
  const moved = await ctx.db.transaction(async (tx) => {
    // Only from the year just read: two carry-overs racing move the goal once.
    const [row] = await tx
      .update(goals)
      .set({ targetYear: fromYear + 1, updatedAt: new Date() })
      .where(and(ownedRow(goals, ctx.accountId, id), eq(goals.targetYear, fromYear)))
      .returning({ id: goals.id });
    if (!row) return false;
    await tx.insert(goalCarryOvers).values({ accountId: ctx.accountId, goalId: id, fromYear, toYear: fromYear + 1, reason: input.reason, createdAt: new Date() });
    return true;
  });
  if (!moved) throw new HttpError(409, 'goal-not-due');
  return getGoal(ctx, id, now);
}
