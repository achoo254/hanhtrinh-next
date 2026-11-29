/**
 * GET /api/plan, and the MCP tool get_plan_progress: this year's goals with their progress, the goals of the years
 * ahead (the 3 and 5 year roadmap), and the milestones still to do that fall due in the next 30 days (today included). "Today" and "this year" are those of Vietnam
 * (Asia/Saigon), whatever the server's time zone.
 */
import type { CareerContext } from './career-context';
import { addDays, saigonToday } from './goal-progress';
import { listGoals, type Goal, type Milestone } from './goals-repository';

/** How far ahead "upcoming" milestones reach, in days. */
export const UPCOMING_DAYS = 30;

export interface UpcomingMilestone extends Milestone {
  readonly goalTitle: string;
}

export interface PlanProgress {
  /** YYYY-MM-DD in Asia/Saigon. */
  readonly today: string;
  readonly year: number;
  /** Goals whose target year is this year. */
  readonly thisYear: readonly Goal[];
  /** Goals whose target year is after this year, nearest year first, each with its progress and milestones. */
  readonly nextYears: readonly Goal[];
  /** Milestones still `todo`, due from today to today + UPCOMING_DAYS, soonest first. */
  readonly upcoming: readonly UpcomingMilestone[];
  /** Every goal of the account (any year), for the overall picture. */
  readonly goalCount: number;
  readonly achievedCount: number;
}

export async function planProgress(ctx: CareerContext, now: Date = new Date()): Promise<PlanProgress> {
  const today = saigonToday(now);
  const year = Number(today.slice(0, 4));
  const until = addDays(today, UPCOMING_DAYS);
  const all = await listGoals(ctx, now);
  const upcoming = all
    .flatMap((goal) => goal.milestones.filter((m) => m.status === 'todo' && m.dueOn >= today && m.dueOn <= until).map((m) => ({ ...m, goalTitle: goal.title })))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.createdAt.getTime() - b.createdAt.getTime());
  return {
    today,
    year,
    thisYear: all.filter((goal) => goal.targetYear === year),
    nextYears: all.filter((goal) => goal.targetYear > year).sort((a, b) => a.targetYear - b.targetYear),
    upcoming,
    goalCount: all.length,
    achievedCount: all.filter((goal) => goal.achieved).length,
  };
}
