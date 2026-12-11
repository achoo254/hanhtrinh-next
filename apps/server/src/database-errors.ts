/**
 * Postgres errors a request can cause, told apart by SQLSTATE: drizzle wraps the driver's error (pg or PGlite) in its
 * own, so the code is looked for along the `cause` chain.
 */
import { DrizzleQueryError } from 'drizzle-orm';
import { HttpError } from './http-error';

export interface PostgresErrorInfo {
  /** SQLSTATE, e.g. 23505. */
  readonly code: string;
  /** Name of the violated constraint, when the server reported one. */
  readonly constraint: string | undefined;
}

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';

/** The request field each CHECK constraint guards, so a 400 names it like a schema error would. */
const CHECK_FIELDS: Readonly<Record<string, string>> = {
  positions_dates_in_order: 'endDate',
  skills_level_range: 'level',
  position_achievements_kind_allowed: 'kind',
  salary_changes_reason_allowed: 'reason',
  goals_horizon_allowed: 'horizon',
  goals_kind_allowed: 'kind',
  goals_income_field_allowed: 'incomeField',
  goals_skill_level_range: 'skillLevel',
  goals_criteria_present: 'kind',
  milestones_status_allowed: 'status',
  goal_carry_overs_years_in_order: 'targetYear',
  work_items_status_allowed: 'status',
  work_items_dates_in_order: 'doneOn',
  work_time_entries_minutes_range: 'minutes',
  work_follow_ups_kind_allowed: 'kind',
};

/** Foreign keys from a record to a position of the same account. */
const POSITION_FOREIGN_KEYS = new Set(['position_achievements_position_fk', 'salary_changes_position_fk', 'work_items_position_fk']);
/** Foreign keys from a record to a work item of the same account. */
const WORK_ITEM_FOREIGN_KEYS = new Set(['work_time_entries_item_fk', 'work_follow_ups_item_fk']);

export function postgresError(error: unknown): PostgresErrorInfo | null {
  let current = error;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== 'object' || current === null) return null;
    if ('code' in current && typeof current.code === 'string' && /^[0-9A-Z]{5}$/.test(current.code)) {
      const constraint = 'constraint' in current && typeof current.constraint === 'string' ? current.constraint : undefined;
      return { code: current.code, constraint };
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return null;
}

/**
 * What a log may say of an error. Drizzle's message holds the query with every parameter, so a person's own text, and
 * Postgres's may quote a value: of a database error only the SQLSTATE (or the driver's code, e.g. ECONNREFUSED) and
 * the constraint are kept.
 */
export function errorForLog(error: unknown): string {
  const info = postgresError(error);
  if (info) return `database error ${info.code}${info.constraint === undefined ? '' : ` (${info.constraint})`}`;
  if (error instanceof DrizzleQueryError) {
    const cause: unknown = error.cause;
    const code = typeof cause === 'object' && cause !== null && 'code' in cause && typeof cause.code === 'string' ? cause.code : 'unknown';
    return `database error ${code}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Whether a database error is a unique-constraint violation (Postgres 23505), wrapped by drizzle or not. */
export function isUniqueViolation(error: unknown): boolean {
  return postgresError(error)?.code === UNIQUE_VIOLATION;
}

/**
 * A CHECK violation (23514) as 400 `invalid-input` naming the field, a foreign-key violation (23503: the position
 * named is gone or another account's) as 404; null for anything else, which stays a 500. The application checks the
 * same rules first, so these only fire on a race or a bug, and never as a 500 the client cannot act on.
 */
export function databaseErrorAsHttp(error: unknown): HttpError | null {
  const info = postgresError(error);
  if (info?.code === CHECK_VIOLATION) return new HttpError(400, 'invalid-input', { field: CHECK_FIELDS[info.constraint ?? ''] ?? '' });
  if (info?.code === FOREIGN_KEY_VIOLATION) {
    const constraint = info.constraint ?? '';
    if (POSITION_FOREIGN_KEYS.has(constraint)) return new HttpError(404, 'position-not-found');
    return new HttpError(404, WORK_ITEM_FOREIGN_KEYS.has(constraint) ? 'work-item-not-found' : 'not-found');
  }
  return null;
}
