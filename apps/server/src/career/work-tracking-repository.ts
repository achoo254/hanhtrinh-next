/**
 * What the work overview counts besides the items themselves: time spent on an item on a day, and the decisions,
 * meetings and tasks that need following up. Both may only name the account's own work items (404
 * `work-item-not-found` otherwise). A follow-up's title and note are private text sealed to the row, like a work item's.
 */
import { randomUUID } from 'node:crypto';
import { workFollowUps, workItems, workTimeEntries, type WORK_FOLLOW_UP_KINDS } from '@hanhtrinh/db';
import { and, eq, gte, sql } from 'drizzle-orm';
import { HttpError } from '../http-error';
import { ensureRoomFor, ownedRow, WORK_FOLLOW_UP_RECORD_CAP, WORK_TIME_RECORD_CAP, type CareerCollection, type CareerContext } from './career-context';
import { saigonToday } from './goal-progress';
import { followUpNoteField, followUpTitleField, openOptional, openText, readable, sealOptional, sealText } from './private-text';
import type { WorkFollowUpCreate, WorkFollowUpPatch, WorkTimeCreate, WorkTimePatch } from './schemas';

/** How far back the list of time entries reaches: the overview looks at most a year back. */
export const WORK_TIME_LIST_DAYS = 366;

async function checkWorkItem(ctx: CareerContext, workItemId: string | null | undefined): Promise<void> {
  if (!workItemId) return;
  const [row] = await ctx.db.select({ id: workItems.id }).from(workItems).where(ownedRow(workItems, ctx.accountId, workItemId));
  if (!row) throw new HttpError(404, 'work-item-not-found');
}

// Time ------------------------------------------------------------------------------------------------------------------

export interface WorkTimeEntry {
  readonly id: string;
  readonly workItemId: string;
  readonly spentOn: string;
  readonly minutes: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const timeColumns = {
  id: workTimeEntries.id,
  workItemId: workTimeEntries.workItemId,
  spentOn: workTimeEntries.spentOn,
  minutes: workTimeEntries.minutes,
  createdAt: workTimeEntries.createdAt,
  updatedAt: workTimeEntries.updatedAt,
};

/** The day `days` before today (Vietnam), as YYYY-MM-DD. */
function daysAgo(days: number): string {
  const today = new Date(`${saigonToday(new Date())}T00:00:00Z`);
  today.setUTCDate(today.getUTCDate() - days);
  return today.toISOString().slice(0, 10);
}

/** Entries of the last WORK_TIME_LIST_DAYS days, newest first. */
export const workTimeRepository: CareerCollection<WorkTimeCreate, WorkTimePatch, WorkTimeEntry> = {
  async list(ctx) {
    return ctx.db
      .select(timeColumns)
      .from(workTimeEntries)
      .where(and(eq(workTimeEntries.accountId, ctx.accountId), gte(workTimeEntries.spentOn, daysAgo(WORK_TIME_LIST_DAYS))))
      .orderBy(sql`${workTimeEntries.spentOn} desc`, sql`${workTimeEntries.createdAt} desc`);
  },

  async get(ctx, id) {
    const [row] = await ctx.db.select(timeColumns).from(workTimeEntries).where(ownedRow(workTimeEntries, ctx.accountId, id));
    return row ?? null;
  },

  async create(ctx, input) {
    await checkWorkItem(ctx, input.workItemId);
    await ensureRoomFor(ctx, workTimeEntries, WORK_TIME_RECORD_CAP);
    const now = new Date();
    const [row] = await ctx.db
      .insert(workTimeEntries)
      .values({ accountId: ctx.accountId, ...input, createdAt: now, updatedAt: now })
      .returning(timeColumns);
    if (!row) throw new Error('work time insert returned no row');
    return row;
  },

  async update(ctx, id, patch) {
    await checkWorkItem(ctx, patch.workItemId);
    const [row] = await ctx.db
      .update(workTimeEntries)
      .set({ ...patch, updatedAt: new Date() })
      .where(ownedRow(workTimeEntries, ctx.accountId, id))
      .returning(timeColumns);
    return row ?? null;
  },

  async remove(ctx, id) {
    const gone = await ctx.db.delete(workTimeEntries).where(ownedRow(workTimeEntries, ctx.accountId, id)).returning({ id: workTimeEntries.id });
    return gone.length > 0;
  },
};

// Follow-ups ------------------------------------------------------------------------------------------------------------

type FollowUpRow = typeof workFollowUps.$inferSelect;
export type WorkFollowUpKind = (typeof WORK_FOLLOW_UP_KINDS)[number];

export interface WorkFollowUp {
  readonly id: string;
  readonly kind: WorkFollowUpKind;
  /** Null only when unreadable. */
  readonly title: string | null;
  /** Null when there is none, or when unreadable. */
  readonly note: string | null;
  readonly workItemId: string | null;
  readonly happenedOn: string;
  readonly dueOn: string | null;
  /** Set once followed up; open until then. */
  readonly doneOn: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  /** Present, and true, only when the title or the note could not be decrypted. */
  readonly unreadable?: true;
}

function openFollowUp(ctx: CareerContext, row: FollowUpRow): WorkFollowUp {
  const title = openText(ctx, followUpTitleField(row.id), row.title);
  const note = openOptional(ctx, followUpNoteField(row.id), row.note);
  const unreadable = title === 'unreadable' || note === 'unreadable';
  return {
    id: row.id,
    kind: row.kind as WorkFollowUpKind,
    title: title === 'unreadable' ? null : title.text,
    note: readable(note),
    workItemId: row.workItemId,
    happenedOn: row.happenedOn,
    dueOn: row.dueOn,
    doneOn: row.doneOn,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(unreadable ? { unreadable: true } : {}),
  };
}

/** Open ones first, the soonest due first (undated last); then closed ones, the latest closed first. */
export const workFollowUpsRepository: CareerCollection<WorkFollowUpCreate, WorkFollowUpPatch, WorkFollowUp> = {
  async list(ctx) {
    const rows = await ctx.db
      .select()
      .from(workFollowUps)
      .where(eq(workFollowUps.accountId, ctx.accountId))
      .orderBy(
        sql`${workFollowUps.doneOn} is not null`,
        sql`${workFollowUps.dueOn} asc nulls last`,
        sql`${workFollowUps.doneOn} desc nulls last`,
        sql`${workFollowUps.happenedOn} desc`,
        sql`${workFollowUps.createdAt} desc`,
      );
    return rows.map((row) => openFollowUp(ctx, row));
  },

  async get(ctx, id) {
    const [row] = await ctx.db.select().from(workFollowUps).where(ownedRow(workFollowUps, ctx.accountId, id));
    return row ? openFollowUp(ctx, row) : null;
  },

  async create(ctx, input) {
    await checkWorkItem(ctx, input.workItemId);
    await ensureRoomFor(ctx, workFollowUps, WORK_FOLLOW_UP_RECORD_CAP);
    // The id is made here: the ciphertexts are bound to it.
    const id = randomUUID();
    const now = new Date();
    const [row] = await ctx.db
      .insert(workFollowUps)
      .values({
        id,
        accountId: ctx.accountId,
        workItemId: input.workItemId ?? null,
        kind: input.kind,
        title: sealText(ctx, followUpTitleField(id), input.title),
        note: sealOptional(ctx, followUpNoteField(id), input.note ?? null),
        happenedOn: input.happenedOn,
        dueOn: input.dueOn ?? null,
        doneOn: input.doneOn ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error('follow-up insert returned no row');
    return openFollowUp(ctx, row);
  },

  async update(ctx, id, patch) {
    await checkWorkItem(ctx, patch.workItemId);
    const { title, note, ...rest } = patch;
    const [row] = await ctx.db
      .update(workFollowUps)
      .set({
        ...rest,
        ...(title === undefined ? {} : { title: sealText(ctx, followUpTitleField(id), title) }),
        ...(note === undefined ? {} : { note: sealOptional(ctx, followUpNoteField(id), note) }),
        updatedAt: new Date(),
      })
      .where(ownedRow(workFollowUps, ctx.accountId, id))
      .returning();
    return row ? openFollowUp(ctx, row) : null;
  },

  async remove(ctx, id) {
    const gone = await ctx.db.delete(workFollowUps).where(ownedRow(workFollowUps, ctx.accountId, id)).returning({ id: workFollowUps.id });
    return gone.length > 0;
  },
};
