/**
 * Work items as the API sends them (apps/server/src/career/work-items-repository.ts) and the calls of /api/work-items.
 * A title or note the server could not decrypt comes back null, the item marked `unreadable`.
 */
import { call, jsonInit } from '../api';
import { collection } from '../career/career-api';
import { readAchievement, type Achievement, type AchievementKind } from '../career/career-types';
import { bool, oneOf, record, str, strOrNull } from '../career/read-json';

export const WORK_ITEM_STATUSES = ['doing', 'paused', 'done'] as const;
export type WorkItemStatus = (typeof WORK_ITEM_STATUSES)[number];

export interface WorkItem {
  readonly id: string;
  /** Null only when unreadable. */
  readonly title: string | null;
  readonly note: string | null;
  /** The project it belongs to, e.g. a product name. */
  readonly project: string | null;
  readonly status: WorkItemStatus;
  readonly positionId: string | null;
  readonly startedOn: string | null;
  /** When it should be finished. */
  readonly dueOn: string | null;
  /** The day it was picked as a focus; today's date makes it today's focus. */
  readonly focusOn: string | null;
  /** What holds it up; null when nothing does. */
  readonly blocker: string | null;
  readonly doneOn: string | null;
  /** The project or achievement made from it. */
  readonly achievementId: string | null;
  /** When it last changed (ISO timestamp): work in progress untouched for long is flagged as stalled. */
  readonly updatedAt: string;
  readonly unreadable: boolean;
}

export interface WorkItemInput {
  readonly title?: string;
  readonly note?: string | null;
  readonly project?: string | null;
  readonly status?: WorkItemStatus;
  readonly positionId?: string | null;
  readonly startedOn?: string | null;
  readonly dueOn?: string | null;
  readonly focusOn?: string | null;
  readonly blocker?: string | null;
  readonly doneOn?: string | null;
}

export function readWorkItem(value: unknown): WorkItem {
  const o = record(value, 'work item');
  return {
    id: str(o, 'id'),
    title: strOrNull(o, 'title'),
    note: strOrNull(o, 'note'),
    project: strOrNull(o, 'project'),
    status: oneOf(o, 'status', WORK_ITEM_STATUSES),
    positionId: strOrNull(o, 'positionId'),
    startedOn: strOrNull(o, 'startedOn'),
    dueOn: strOrNull(o, 'dueOn'),
    focusOn: strOrNull(o, 'focusOn'),
    blocker: strOrNull(o, 'blocker'),
    doneOn: strOrNull(o, 'doneOn'),
    achievementId: strOrNull(o, 'achievementId'),
    updatedAt: str(o, 'updatedAt'),
    unreadable: bool(o, 'unreadable'),
  };
}

export const workItemsApi = collection<WorkItem, WorkItemInput>('/api/work-items', readWorkItem);

/** Makes a project or achievement of a finished item in its job. */
export async function promoteWorkItem(id: string, kind: AchievementKind): Promise<{ readonly workItem: WorkItem; readonly achievement: Achievement }> {
  const o = record(await call(`/api/work-items/${encodeURIComponent(id)}/promote`, jsonInit('POST', { kind })), 'promotion');
  return { workItem: readWorkItem(o.workItem), achievement: readAchievement(o.achievement) };
}
