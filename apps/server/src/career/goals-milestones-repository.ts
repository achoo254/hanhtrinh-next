/**
 * Milestones of a goal, always within `ctx.accountId`: a goal or milestone of another account answers null / false
 * like a missing one. A new milestone starts `todo` unless a status is given.
 *
 * Entry points for the REST routes and the MCP tools:
 *   listMilestones(ctx, goalId)                       by due date; null when the goal is not the account's
 *   createMilestone(ctx, goalId, input)               null when the goal is not the account's
 *   updateMilestone(ctx, goalId, id, patch)           null when no such milestone of that goal
 *   removeMilestone(ctx, goalId, id)
 *   setMilestoneStatus(ctx, id, status)               by the milestone's id alone (todo | done | dropped)
 *   changeMilestone(ctx, id, patch), removeMilestoneById(ctx, id)   by the milestone's id alone
 */
import { milestones } from '@hanhtrinh/db';
import { and, asc, eq, getTableColumns } from 'drizzle-orm';
import { ensureRoomFor, ownedRow, RECORD_CAP, type CareerContext } from './career-context';
import { asMilestone, ownsGoal, type Milestone } from './goals-repository';
import type { MilestoneCreate, MilestonePatch, MilestoneStatus } from './goals-schemas';

const { accountId: _owner, ...columns } = getTableColumns(milestones);


/** `account_id = me AND goal_id = $goal AND id = $id`. */
const ownedMilestone = (ctx: CareerContext, goalId: string, id: string) => and(ownedRow(milestones, ctx.accountId, id), eq(milestones.goalId, goalId));

export async function listMilestones(ctx: CareerContext, goalId: string): Promise<Milestone[] | null> {
  if (!(await ownsGoal(ctx, goalId))) return null;
  const rows = await ctx.db
    .select(columns)
    .from(milestones)
    .where(and(eq(milestones.accountId, ctx.accountId), eq(milestones.goalId, goalId)))
    .orderBy(asc(milestones.dueOn), asc(milestones.createdAt));
  return rows.map(asMilestone);
}

export async function createMilestone(ctx: CareerContext, goalId: string, input: MilestoneCreate): Promise<Milestone | null> {
  if (!(await ownsGoal(ctx, goalId))) return null;
  await ensureRoomFor(ctx, milestones, RECORD_CAP);
  const now = new Date();
  const [row] = await ctx.db
    .insert(milestones)
    .values({
      accountId: ctx.accountId,
      goalId,
      title: input.title,
      dueOn: input.dueOn,
      status: input.status ?? 'todo',
      note: input.note ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning(columns);
  if (!row) throw new Error('milestone insert returned no row');
  return asMilestone(row);
}

export async function updateMilestone(ctx: CareerContext, goalId: string, id: string, patch: MilestonePatch): Promise<Milestone | null> {
  const [row] = await ctx.db
    .update(milestones)
    .set({ ...patch, updatedAt: new Date() })
    .where(ownedMilestone(ctx, goalId, id))
    .returning(columns);
  return row ? asMilestone(row) : null;
}

export async function removeMilestone(ctx: CareerContext, goalId: string, id: string): Promise<boolean> {
  const gone = await ctx.db.delete(milestones).where(ownedMilestone(ctx, goalId, id)).returning({ id: milestones.id });
  return gone.length > 0;
}

/** Changes a milestone found by its own id (the MCP tools address it without its goal); null when it is not the account's. */
export async function changeMilestone(ctx: CareerContext, id: string, patch: MilestonePatch): Promise<Milestone | null> {
  const [row] = await ctx.db.update(milestones).set({ ...patch, updatedAt: new Date() }).where(ownedRow(milestones, ctx.accountId, id)).returning(columns);
  return row ? asMilestone(row) : null;
}

/** Deletes a milestone found by its own id; false when it is not the account's. */
export async function removeMilestoneById(ctx: CareerContext, id: string): Promise<boolean> {
  const gone = await ctx.db.delete(milestones).where(ownedRow(milestones, ctx.accountId, id)).returning({ id: milestones.id });
  return gone.length > 0;
}

/** Marks a milestone done, dropped or back to do, found by its own id; null when it is not the account's. */
export async function setMilestoneStatus(ctx: CareerContext, id: string, status: MilestoneStatus): Promise<Milestone | null> {
  const [row] = await ctx.db.update(milestones).set({ status, updatedAt: new Date() }).where(ownedRow(milestones, ctx.accountId, id)).returning(columns);
  return row ? asMilestone(row) : null;
}
