/**
 * Work in progress of one account: what the person is doing now, put aside, or has finished. Title, note, project and
 * blocker are private text (private-text.ts), sealed to the row. `doneOn` follows the status: filled with today (Vietnam) when an
 * item becomes `done` without one, and cleared whenever it is not `done`. A finished item with a job can become a
 * project or achievement of that job (promoteWorkItem), once.
 */
import { randomUUID } from 'node:crypto';
import { workItems, type WORK_ITEM_STATUSES } from '@hanhtrinh/db';
import { and, eq, sql } from 'drizzle-orm';
import { HttpError } from '../http-error';
import { ensureRoomFor, ownedRow, WORK_ITEM_RECORD_CAP, type CareerCollection, type CareerContext } from './career-context';
import { saigonToday } from './goal-progress';
import { checkPosition } from './income-repository';
import { createAchievement, type Achievement } from './positions-repository';
import { openOptional, openText, readable, sealOptional, sealText, workItemBlockerField, workItemNoteField, workItemProjectField, workItemTitleField } from './private-text';
import type { WorkItemCreate, WorkItemPatch, WorkItemPromote } from './schemas';

type WorkItemRow = typeof workItems.$inferSelect;
export type WorkItemStatus = (typeof WORK_ITEM_STATUSES)[number];

export interface WorkItem {
  readonly id: string;
  /** Null only when unreadable. */
  readonly title: string | null;
  /** Null when there is none, or when unreadable. */
  readonly note: string | null;
  /** Null when there is none, or when unreadable. */
  readonly project: string | null;
  readonly status: WorkItemStatus;
  readonly positionId: string | null;
  readonly startedOn: string | null;
  readonly dueOn: string | null;
  readonly focusOn: string | null;
  /** What holds it up. Null when nothing does, or when unreadable. */
  readonly blocker: string | null;
  readonly doneOn: string | null;
  /** The project or achievement made from it, when it was promoted. */
  readonly achievementId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  /** Present, and true, only when one of its private texts could not be decrypted. */
  readonly unreadable?: true;
}

function openWorkItem(ctx: CareerContext, row: WorkItemRow): WorkItem {
  const title = openText(ctx, workItemTitleField(row.id), row.title);
  const note = openOptional(ctx, workItemNoteField(row.id), row.note);
  const project = openOptional(ctx, workItemProjectField(row.id), row.project);
  const blocker = openOptional(ctx, workItemBlockerField(row.id), row.blocker);
  const unreadable = title === 'unreadable' || note === 'unreadable' || project === 'unreadable' || blocker === 'unreadable';
  return {
    id: row.id,
    title: title === 'unreadable' ? null : title.text,
    note: readable(note),
    project: readable(project),
    status: row.status as WorkItemStatus,
    positionId: row.positionId,
    startedOn: row.startedOn,
    dueOn: row.dueOn,
    focusOn: row.focusOn,
    blocker: readable(blocker),
    doneOn: row.doneOn,
    achievementId: row.achievementId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(unreadable ? { unreadable: true } : {}),
  };
}

/** The finish date an item keeps: none unless done; when done, the one given, else the one stored, else today. */
function doneOnFor(status: WorkItemStatus, given: string | null | undefined, stored: string | null): string | null {
  if (status !== 'done') return null;
  return given ?? stored ?? saigonToday(new Date());
}

/** Being done first, then put aside, then finished; the newest of each first. */
const STATUS_ORDER = sql`case ${workItems.status} when 'doing' then 0 when 'paused' then 1 else 2 end`;

export const workItemsRepository: CareerCollection<WorkItemCreate, WorkItemPatch, WorkItem> = {
  async list(ctx) {
    const rows = await ctx.db
      .select()
      .from(workItems)
      .where(eq(workItems.accountId, ctx.accountId))
      .orderBy(STATUS_ORDER, sql`${workItems.doneOn} desc nulls last`, sql`${workItems.startedOn} desc nulls last`, sql`${workItems.createdAt} desc`);
    return rows.map((row) => openWorkItem(ctx, row));
  },

  async get(ctx, id) {
    const [row] = await ctx.db.select().from(workItems).where(ownedRow(workItems, ctx.accountId, id));
    return row ? openWorkItem(ctx, row) : null;
  },

  async create(ctx, input) {
    await checkPosition(ctx, input.positionId);
    await ensureRoomFor(ctx, workItems, WORK_ITEM_RECORD_CAP);
    // The id is made here: the ciphertexts are bound to it.
    const id = randomUUID();
    const status = input.status ?? 'doing';
    const now = new Date();
    const [row] = await ctx.db
      .insert(workItems)
      .values({
        id,
        accountId: ctx.accountId,
        positionId: input.positionId ?? null,
        title: sealText(ctx, workItemTitleField(id), input.title),
        note: sealOptional(ctx, workItemNoteField(id), input.note ?? null),
        project: sealOptional(ctx, workItemProjectField(id), input.project ?? null),
        status,
        startedOn: input.startedOn ?? null,
        dueOn: input.dueOn ?? null,
        focusOn: input.focusOn ?? null,
        blocker: sealOptional(ctx, workItemBlockerField(id), input.blocker ?? null),
        doneOn: doneOnFor(status, input.doneOn, null),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error('work item insert returned no row');
    return openWorkItem(ctx, row);
  },

  async update(ctx, id, patch) {
    const [stored] = await ctx.db.select({ status: workItems.status, doneOn: workItems.doneOn }).from(workItems).where(ownedRow(workItems, ctx.accountId, id));
    if (!stored) return null;
    await checkPosition(ctx, patch.positionId);
    const { title, note, project, blocker, doneOn, ...rest } = patch;
    const status = patch.status ?? (stored.status as WorkItemStatus);
    const [row] = await ctx.db
      .update(workItems)
      .set({
        ...rest,
        ...(title === undefined ? {} : { title: sealText(ctx, workItemTitleField(id), title) }),
        ...(note === undefined ? {} : { note: sealOptional(ctx, workItemNoteField(id), note) }),
        ...(project === undefined ? {} : { project: sealOptional(ctx, workItemProjectField(id), project) }),
        ...(blocker === undefined ? {} : { blocker: sealOptional(ctx, workItemBlockerField(id), blocker) }),
        doneOn: doneOnFor(status, doneOn, stored.doneOn),
        updatedAt: new Date(),
      })
      .where(ownedRow(workItems, ctx.accountId, id))
      .returning();
    return row ? openWorkItem(ctx, row) : null;
  },

  async remove(ctx, id) {
    const gone = await ctx.db.delete(workItems).where(ownedRow(workItems, ctx.accountId, id)).returning({ id: workItems.id });
    return gone.length > 0;
  },
};

/**
 * Makes a project or achievement of a finished work item, in its job, dated the day it was finished; only the title goes
 * across (the note stays private here). One transaction: the record is made and the item remembers it. Null when the
 * item is not the account's; 409 `work-item-not-done`, `work-item-no-position` or `work-item-promoted` otherwise.
 */
export async function promoteWorkItem(
  outer: CareerContext,
  id: string,
  { kind }: WorkItemPromote,
): Promise<{ readonly workItem: WorkItem; readonly achievement: Achievement } | null> {
  return outer.db.transaction(async (tx) => {
    const ctx: CareerContext = { ...outer, db: tx };
    const [row] = await tx.select().from(workItems).where(ownedRow(workItems, ctx.accountId, id)).for('update');
    if (!row) return null;
    if (row.status !== 'done') throw new HttpError(409, 'work-item-not-done');
    if (row.positionId === null) throw new HttpError(409, 'work-item-no-position');
    if (row.achievementId !== null) throw new HttpError(409, 'work-item-promoted');
    const item = openWorkItem(ctx, row);
    if (item.title === null) throw new HttpError(409, 'work-item-unreadable');
    const achievement = await createAchievement(ctx, row.positionId, { kind, title: item.title, achievedOn: row.doneOn });
    if (!achievement) throw new HttpError(404, 'position-not-found');
    const [updated] = await tx
      .update(workItems)
      .set({ achievementId: achievement.id, updatedAt: new Date() })
      .where(and(eq(workItems.accountId, ctx.accountId), eq(workItems.id, row.id)))
      .returning();
    if (!updated) throw new Error('work item update returned no row');
    return { workItem: openWorkItem(ctx, updated), achievement };
  });
}
