/**
 * The work overview, computed from what the person recorded (no guesses): the projects they carry, the work being done,
 * today's focus, what is late, blocked or stalled, where their time went, and what needs following up. Pure, so the
 * /work dashboard and the HTML report show the same figures.
 */
import type { Position } from '../career/career-types';
import type { WorkItem } from './work-items-api';
import type { FollowUp, WorkTimeEntry } from './work-tracking-api';

/** Work in progress untouched for this many days is flagged as stalled. */
export const STALLED_DAYS = 14;
/** Unfinished work due within this many days is suggested as a focus when none is picked. */
export const DUE_SOON_DAYS = 3;
/** The periods the time breakdown can cover, in days. */
export const TIME_RANGES = [7, 30, 90] as const;
/** A project whose work changed or got time logged within this many minutes counts as active right now. */
export const ACTIVE_MINUTES = 30;
export type TimeRange = (typeof TIME_RANGES)[number];

export type RiskReason = 'blocked' | 'late' | 'stalled';

export interface ProjectSummary {
  /** Null: work recorded without a project. */
  readonly name: string | null;
  readonly doing: number;
  readonly paused: number;
  /** Unfinished items that are late or blocked. */
  readonly atRisk: number;
  readonly doneInRange: number;
  readonly minutes: number;
  readonly minutesToday: number;
  /** The latest change to its work or its logged time (ISO timestamp); null when none is known. */
  readonly lastActiveAt: string | null;
  /** Touched within ACTIVE_MINUTES. */
  readonly active: boolean;
}

export interface RiskItem {
  readonly item: WorkItem;
  readonly reasons: readonly RiskReason[];
  /** Days past its due date, when late. */
  readonly daysLate: number | null;
}

export interface TimeShare {
  /** A position id, a project name, or null for "none". */
  readonly key: string | null;
  readonly label: string | null;
  readonly minutes: number;
  /** Of the period's total, 0 to 1. */
  readonly share: number;
}

export interface FollowUpView {
  readonly followUp: FollowUp;
  readonly overdue: boolean;
  readonly itemTitle: string | null;
}

export interface WorkOverview {
  readonly today: string;
  readonly range: TimeRange;
  readonly rangeStart: string;
  readonly projects: readonly ProjectSummary[];
  readonly inProgress: readonly WorkItem[];
  readonly focus: readonly WorkItem[];
  /** When nothing is picked for today: late or soon-due work in progress, as suggestions. */
  readonly suggestedFocus: readonly WorkItem[];
  readonly atRisk: readonly RiskItem[];
  readonly totalMinutes: number;
  readonly timeByPosition: readonly TimeShare[];
  readonly timeByProject: readonly TimeShare[];
  readonly openFollowUps: readonly FollowUpView[];
  readonly counts: {
    readonly doing: number;
    readonly paused: number;
    readonly focus: number;
    readonly atRisk: number;
    readonly openFollowUps: number;
    readonly overdueFollowUps: number;
  };
}

export interface OverviewInput {
  readonly items: readonly WorkItem[];
  readonly time: readonly WorkTimeEntry[];
  readonly followUps: readonly FollowUp[];
  readonly positions: readonly Position[];
  /** YYYY-MM-DD in the person's time zone. */
  readonly today: string;
  /** The current time (epoch milliseconds), for how recently a project was active. */
  readonly now: number;
  readonly range: TimeRange;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const isOpen = (item: WorkItem): boolean => item.status !== 'done';
const isLate = (item: WorkItem, today: string): boolean => isOpen(item) && item.dueOn !== null && item.dueOn < today;
const isBlocked = (item: WorkItem): boolean => isOpen(item) && item.blocker !== null;

/** The local calendar day of an ISO timestamp, as YYYY-MM-DD. */
function dayOf(timestamp: string): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function riskOf(item: WorkItem, today: string): RiskItem | null {
  const reasons: RiskReason[] = [];
  if (isBlocked(item)) reasons.push('blocked');
  if (isLate(item, today)) reasons.push('late');
  if (item.status === 'doing' && daysBetween(dayOf(item.updatedAt), today) >= STALLED_DAYS) reasons.push('stalled');
  if (reasons.length === 0) return null;
  return { item, reasons, daysLate: item.dueOn !== null && isLate(item, today) ? daysBetween(item.dueOn, today) : null };
}

/** Soonest due first, undated last; then the latest started first. */
function byDue(a: WorkItem, b: WorkItem): number {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn.localeCompare(b.dueOn);
  }
  return (b.startedOn ?? '').localeCompare(a.startedOn ?? '');
}

function shares(totals: ReadonlyMap<string | null, number>, labelOf: (key: string | null) => string | null): TimeShare[] {
  const total = [...totals.values()].reduce((sum, minutes) => sum + minutes, 0);
  return [...totals.entries()]
    .map(([key, minutes]) => ({ key, label: labelOf(key), minutes, share: total === 0 ? 0 : minutes / total }))
    .sort((a, b) => b.minutes - a.minutes);
}

function add(map: Map<string | null, number>, key: string | null, minutes: number): void {
  map.set(key, (map.get(key) ?? 0) + minutes);
}

/** The latest of the given ISO timestamps, or null when there is none. */
function latest(timestamps: readonly (string | null)[]): string | null {
  let best: string | null = null;
  for (const stamp of timestamps) if (stamp !== null && (best === null || Date.parse(stamp) > Date.parse(best))) best = stamp;
  return best;
}

export function workOverview({ items, time, followUps, positions, today, now, range }: OverviewInput): WorkOverview {
  const rangeStart = addDays(today, -(range - 1));
  const itemById = new Map(items.map((item) => [item.id, item]));
  const inRange = time.filter((entry) => entry.spentOn >= rangeStart && entry.spentOn <= today);

  const byPosition = new Map<string | null, number>();
  const byProject = new Map<string | null, number>();
  for (const entry of inRange) {
    const item = itemById.get(entry.workItemId);
    add(byPosition, item?.positionId ?? null, entry.minutes);
    add(byProject, item?.project ?? null, entry.minutes);
  }
  const positionLabel = (id: string | null): string | null => positions.find((p) => p.id === id)?.title ?? null;

  const projectNames = new Set<string | null>();
  for (const item of items) if (isOpen(item) || (item.doneOn !== null && item.doneOn >= rangeStart)) projectNames.add(item.project);
  const projects = [...projectNames]
    .map((name): ProjectSummary => {
      const own = items.filter((item) => item.project === name);
      const ownIds = new Set(own.map((item) => item.id));
      const ownTime = time.filter((entry) => ownIds.has(entry.workItemId));
      const lastActiveAt = latest([...own.map((item) => item.updatedAt), ...ownTime.map((entry) => entry.updatedAt)]);
      return {
        name,
        doing: own.filter((item) => item.status === 'doing').length,
        paused: own.filter((item) => item.status === 'paused').length,
        atRisk: own.filter((item) => isLate(item, today) || isBlocked(item)).length,
        doneInRange: own.filter((item) => item.doneOn !== null && item.doneOn >= rangeStart).length,
        minutes: byProject.get(name) ?? 0,
        minutesToday: ownTime.filter((entry) => entry.spentOn === today).reduce((sum, entry) => sum + entry.minutes, 0),
        lastActiveAt,
        active: lastActiveAt !== null && now - Date.parse(lastActiveAt) < ACTIVE_MINUTES * 60_000,
      };
    })
    .sort(
      (a, b) =>
        (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) ||
        Number(b.active) - Number(a.active) ||
        b.doing + b.paused - (a.doing + a.paused) ||
        b.minutes - a.minutes,
    );

  const inProgress = items.filter((item) => item.status === 'doing').sort(byDue);
  const focus = items.filter((item) => isOpen(item) && item.focusOn === today).sort(byDue);
  const suggestedFocus =
    focus.length > 0 ? [] : inProgress.filter((item) => item.dueOn !== null && daysBetween(today, item.dueOn) <= DUE_SOON_DAYS && !isBlocked(item)).slice(0, 3);
  const atRisk = items
    .map((item) => riskOf(item, today))
    .filter((risk): risk is RiskItem => risk !== null)
    .sort((a, b) => b.reasons.length - a.reasons.length || (b.daysLate ?? -1) - (a.daysLate ?? -1));

  const openFollowUps = followUps
    .filter((followUp) => followUp.doneOn === null)
    .map((followUp) => ({
      followUp,
      overdue: followUp.dueOn !== null && followUp.dueOn < today,
      itemTitle: followUp.workItemId === null ? null : (itemById.get(followUp.workItemId)?.title ?? null),
    }));

  return {
    today,
    range,
    rangeStart,
    projects,
    inProgress,
    focus,
    suggestedFocus,
    atRisk,
    totalMinutes: inRange.reduce((sum, entry) => sum + entry.minutes, 0),
    timeByPosition: shares(byPosition, positionLabel),
    timeByProject: shares(byProject, (name) => name),
    openFollowUps,
    counts: {
      doing: inProgress.length,
      paused: items.filter((item) => item.status === 'paused').length,
      focus: focus.length,
      atRisk: atRisk.length,
      openFollowUps: openFollowUps.length,
      overdueFollowUps: openFollowUps.filter((view) => view.overdue).length,
    },
  };
}

/** Minutes as "1 giờ 30 phút"-style parts: whole hours and the rest. */
export function hoursAndMinutes(minutes: number): { readonly hours: number; readonly minutes: number } {
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
