/**
 * How far a goal has come, worked out from the account's own records (pure: no database, no clock). Nobody ticks a
 * goal off by hand: recording an income above the threshold, a matching job or a skill at the level reaches it.
 *
 *   income   → the target year's actual income (the chosen field) over the threshold; reached at or above it
 *   position → reached (1) once a job with that title started on or before the end of the target year, else 0
 *   skill    → the recorded level over the wanted level; reached at or above it
 *   other    → milestones done over milestones not dropped; reached when every one of them is done
 *
 * Missing data (no income for that year, no such job or skill, no milestone, an amount that could not be decrypted)
 * is progress 0, never an error.
 */
import type { GoalIncomeField, GoalKind, MilestoneStatus } from './goals-schemas';

/** The criterion of a goal as the repository reads it; `incomeThreshold` is null when it could not be decrypted. */
export interface GoalCriterion {
  readonly kind: GoalKind;
  readonly targetYear: number;
  readonly incomeField: GoalIncomeField | null;
  readonly incomeThreshold: number | null;
  readonly positionTitle: string | null;
  readonly skillName: string | null;
  readonly skillLevel: number | null;
  readonly milestones: readonly { readonly status: MilestoneStatus }[];
}

/** The records progress is measured on. Income amounts are decrypted; null when not given or unreadable. */
export interface GoalProgressData {
  readonly incomeYears: readonly { readonly year: number; readonly net: number | null; readonly gross: number | null }[];
  readonly positions: readonly { readonly title: string; readonly startDate: string }[];
  readonly skills: readonly { readonly name: string; readonly level: number }[];
}

export interface GoalProgress {
  /** From 0 to 1. */
  readonly progress: number;
  readonly achieved: boolean;
}

const NONE: GoalProgress = { progress: 0, achieved: false };

/** Titles and names compare without case, accents kept, surrounding and repeated spaces ignored. */
export function sameName(a: string, b: string): boolean {
  const normal = (value: string): string => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  return normal(a) === normal(b);
}

const ratio = (have: number, want: number): GoalProgress => ({ progress: Math.min(1, Math.max(0, have / want)), achieved: have >= want });

export function computeGoalProgress(goal: GoalCriterion, data: GoalProgressData): GoalProgress {
  switch (goal.kind) {
    case 'income': {
      if (goal.incomeField === null || goal.incomeThreshold === null || goal.incomeThreshold <= 0) return NONE;
      const actual = data.incomeYears.find((y) => y.year === goal.targetYear)?.[goal.incomeField] ?? null;
      return actual === null ? NONE : ratio(actual, goal.incomeThreshold);
    }
    case 'position': {
      const title = goal.positionTitle;
      if (title === null) return NONE;
      const yearEnd = `${goal.targetYear}-12-31`;
      const held = data.positions.some((p) => p.startDate <= yearEnd && sameName(p.title, title));
      return held ? { progress: 1, achieved: true } : NONE;
    }
    case 'skill': {
      const name = goal.skillName;
      if (name === null || goal.skillLevel === null || goal.skillLevel <= 0) return NONE;
      const level = Math.max(0, ...data.skills.filter((s) => sameName(s.name, name)).map((s) => s.level));
      return ratio(level, goal.skillLevel);
    }
    case 'other': {
      const counted = goal.milestones.filter((m) => m.status !== 'dropped');
      if (counted.length === 0) return NONE;
      return ratio(counted.filter((m) => m.status === 'done').length, counted.length);
    }
  }
}

/**
 * Whether an unfinished goal may move to the next year: its target year is this year (the year is ending) or already
 * past. A goal already reached stays where it is.
 */
export function canCarryOver(goal: { readonly targetYear: number }, progress: GoalProgress, currentYear: number): boolean {
  return !progress.achieved && goal.targetYear <= currentYear;
}

/** Today's date in Vietnam (Asia/Saigon), YYYY-MM-DD, whatever the server's own time zone. */
export function saigonToday(now: Date): string {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** A YYYY-MM-DD date moved by whole days (calendar arithmetic in UTC, so no time-zone shift). */
export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
