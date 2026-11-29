/**
 * When the reminders fall, in Vietnam time (UTC+7 all year):
 *   - the last day of each quarter at 20:00: review this quarter's roadmap (period `YYYY-Qn`);
 *   - 2 January at 20:00: close last year's income and set this year's goals (period `YYYY-new-year`).
 * A reminder is sent on its day from 20:00 until midnight, so a server restarted in the evening still sends it; a
 * missed day is not sent late. The same periods show as banners in the app for a while after (BANNER_DAYS).
 */
import { saigonToday } from '../career/goal-progress';

export type ReminderKind = 'quarter-review' | 'new-year';

export interface ReminderPeriod {
  /** `2026-Q4` or `2027-new-year`: the key of reminder_sends and of a dismissed banner. */
  readonly id: string;
  readonly kind: ReminderKind;
  readonly year: number;
  /** 1–4 for a quarter review. */
  readonly quarter: number | null;
  /** The day it falls on (YYYY-MM-DD, Vietnam). */
  readonly day: string;
  /** Last day of the quarter reviewed (YYYY-MM-DD), for counting the milestones still open. */
  readonly quarterEnd: string | null;
}

/** Hour of the day (Vietnam) the reminders go out. */
export const SEND_HOUR = 20;
/** Days a period's banner stays in the app, its own day included. */
export const BANNER_DAYS = { 'quarter-review': 14, 'new-year': 30 } as const;
const QUARTER_END = ['03-31', '06-30', '09-30', '12-31'] as const;
const DAY_MS = 24 * 60 * 60_000;

export function saigonHour(now: Date): number {
  return (now.getUTCHours() + 7) % 24;
}

export function quarterPeriod(year: number, quarter: number): ReminderPeriod {
  const day = `${year}-${QUARTER_END[quarter - 1] ?? '12-31'}`;
  return { id: `${year}-Q${quarter}`, kind: 'quarter-review', year, quarter, day, quarterEnd: day };
}

export function newYearPeriod(year: number): ReminderPeriod {
  return { id: `${year}-new-year`, kind: 'new-year', year, quarter: null, day: `${year}-01-02`, quarterEnd: null };
}

/** The period whose reminder falls on this Vietnamese day, if any. */
export function periodOfDay(day: string): ReminderPeriod | null {
  const year = Number(day.slice(0, 4));
  const monthDay = day.slice(5);
  if (monthDay === '01-02') return newYearPeriod(year);
  const index = QUARTER_END.findIndex((end) => end === monthDay);
  return index >= 0 ? quarterPeriod(year, index + 1) : null;
}

/** The period to send now: today's, once it is SEND_HOUR or later in Vietnam. */
export function duePeriod(now: Date): ReminderPeriod | null {
  if (saigonHour(now) < SEND_HOUR) return null;
  return periodOfDay(saigonToday(now));
}

/** Periods whose banner shows today: from their day for BANNER_DAYS days, newest first. */
export function bannerPeriods(now: Date): ReminderPeriod[] {
  const today = saigonToday(now);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const found: ReminderPeriod[] = [];
  for (let back = 0; back < BANNER_DAYS['new-year']; back += 1) {
    const day = new Date(todayMs - back * DAY_MS).toISOString().slice(0, 10);
    const period = periodOfDay(day);
    if (period && back < BANNER_DAYS[period.kind]) found.push(period);
  }
  return found;
}
