/**
 * Time spent on work items and the decisions, meetings and tasks to follow up, as the API sends them
 * (apps/server/src/career/work-tracking-repository.ts), and the calls of /api/work-time and /api/work-follow-ups.
 * A follow-up's title or note the server could not decrypt comes back null, the follow-up marked `unreadable`.
 */
import { collection } from '../career/career-api';
import { bool, int, oneOf, record, str, strOrNull } from '../career/read-json';

export interface WorkTimeEntry {
  readonly id: string;
  readonly workItemId: string;
  readonly spentOn: string;
  readonly minutes: number;
  /** When it was last logged or changed (ISO timestamp); null when the answer leaves it out. */
  readonly updatedAt: string | null;
}

export interface WorkTimeInput {
  readonly workItemId?: string;
  readonly spentOn?: string;
  readonly minutes?: number;
}

export function readWorkTimeEntry(value: unknown): WorkTimeEntry {
  const o = record(value, 'time entry');
  return { id: str(o, 'id'), workItemId: str(o, 'workItemId'), spentOn: str(o, 'spentOn'), minutes: int(o, 'minutes'), updatedAt: strOrNull(o, 'updatedAt') };
}

/** The list holds the entries of the last year. */
export const workTimeApi = collection<WorkTimeEntry, WorkTimeInput>('/api/work-time', readWorkTimeEntry);

export const FOLLOW_UP_KINDS = ['decision', 'meeting', 'task'] as const;
export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];

export interface FollowUp {
  readonly id: string;
  readonly kind: FollowUpKind;
  /** Null only when unreadable. */
  readonly title: string | null;
  readonly note: string | null;
  readonly workItemId: string | null;
  readonly happenedOn: string;
  readonly dueOn: string | null;
  /** Set once followed up; open until then. */
  readonly doneOn: string | null;
  readonly unreadable: boolean;
}

export interface FollowUpInput {
  readonly kind?: FollowUpKind;
  readonly title?: string;
  readonly note?: string | null;
  readonly workItemId?: string | null;
  readonly happenedOn?: string;
  readonly dueOn?: string | null;
  readonly doneOn?: string | null;
}

export function readFollowUp(value: unknown): FollowUp {
  const o = record(value, 'follow-up');
  return {
    id: str(o, 'id'),
    kind: oneOf(o, 'kind', FOLLOW_UP_KINDS),
    title: strOrNull(o, 'title'),
    note: strOrNull(o, 'note'),
    workItemId: strOrNull(o, 'workItemId'),
    happenedOn: str(o, 'happenedOn'),
    dueOn: strOrNull(o, 'dueOn'),
    doneOn: strOrNull(o, 'doneOn'),
    unreadable: bool(o, 'unreadable'),
  };
}

/** Open ones first, the soonest due first. */
export const followUpsApi = collection<FollowUp, FollowUpInput>('/api/work-follow-ups', readFollowUp);
