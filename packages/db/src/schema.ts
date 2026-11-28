import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, integer, pgTable, primaryKey, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

/** A hoandat.com account that signed in here, known only by the IdP's subject. */
export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** `sub` of the ID token from auth.hoandat.com: the account's identity. */
  sub: text('sub').notNull().unique(),
  /**
   * Display name, picture URL (https only) and email from the IdP's userinfo, refreshed at every sign-in and shown
   * only to the person (header account menu, greeting). Null until the first sign-in that returned them.
   */
  name: text('name'),
  picture: text('picture'),
  email: text('email'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

/** Web sessions: the id is the sha256 of the cookie token, so a database leak hands out no live session. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_account_idx').on(t.accountId)],
);

// Career data. Every table belongs to one account (ON DELETE CASCADE, so the IdP's account-deleted notice removes
// it all) and is only read or written through the owner-scoped repositories of apps/server/src/career/. Columns
// holding money are `text`: a ciphertext from @hanhtrinh/crypto (`v2.kid.iv.tag.ciphertext`), never a number. Dates
// without a time are `date` in string mode (YYYY-MM-DD).

/** Allowed values of the text enums, checked by the database too (CHECK constraints below). */
export const ACHIEVEMENT_KINDS = ['project', 'achievement'] as const;
export const SALARY_CHANGE_REASONS = ['joined', 'raise', 'promotion', 'other'] as const;
export const SKILL_LEVEL_MIN = 1;
export const SKILL_LEVEL_MAX = 5;

/** `'a', 'b'` for an IN list of constants defined here (never user input). */
const sqlList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

const ownerAccountId = () =>
  uuid('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull();

/** One per account, made on first visit. `slug` is the address of the public CV (`/@slug`), off by default. */
export const profiles = pgTable('profiles', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  slug: text('slug').notNull().unique(),
  displayName: text('display_name'),
  headline: text('headline'),
  bio: text('bio'),
  /** The public CV as a whole, then each section it may show. Income, roadmap and journal are never public. */
  cvPublic: boolean('cv_public').notNull().default(false),
  showPositions: boolean('show_positions').notNull().default(false),
  showSkills: boolean('show_skills').notNull().default(false),
  showCertifications: boolean('show_certifications').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A job held: company, title, dates (`estimated` when remembered only roughly). */
export const positions = pgTable(
  'positions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    company: text('company').notNull(),
    title: text('title').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    /** Null while the job is current. */
    endDate: date('end_date', { mode: 'string' }),
    description: text('description'),
    leaveReason: text('leave_reason'),
    estimated: boolean('estimated').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('positions_account_idx').on(t.accountId, t.startDate),
    // Target of the composite foreign keys below: a row may only name a position of its own account.
    unique('positions_account_id_id_unique').on(t.accountId, t.id),
    check('positions_dates_in_order', sql`${t.endDate} is null or ${t.endDate} >= ${t.startDate}`),
  ],
);

/** A project or an achievement within one position. */
export const positionAchievements = pgTable(
  'position_achievements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    /** A position of the same account (composite foreign key below); deleting it deletes its achievements. */
    positionId: uuid('position_id').notNull(),
    /** One of ACHIEVEMENT_KINDS. */
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    achievedOn: date('achieved_on', { mode: 'string' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('position_achievements_position_idx').on(t.accountId, t.positionId),
    foreignKey({ name: 'position_achievements_position_fk', columns: [t.accountId, t.positionId], foreignColumns: [positions.accountId, positions.id] }).onDelete(
      'cascade',
    ),
    check('position_achievements_kind_allowed', sql`${t.kind} in (${sqlList(ACHIEVEMENT_KINDS)})`),
  ],
);

/** Income of one calendar year: each amount actual and target, encrypted; null when not given. */
export const incomeYears = pgTable(
  'income_years',
  {
    accountId: ownerAccountId(),
    year: integer('year').notNull(),
    grossActual: text('gross_actual'),
    grossTarget: text('gross_target'),
    netActual: text('net_actual'),
    netTarget: text('net_target'),
    bonusActual: text('bonus_actual'),
    bonusTarget: text('bonus_target'),
    sideActual: text('side_actual'),
    sideTarget: text('side_target'),
    estimated: boolean('estimated').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.year] })],
);

/**
 * A change of monthly salary (joining, a raise, a promotion), the amount encrypted. The id is made by the server
 * before the insert, because the ciphertext is bound to it.
 */
export const salaryChanges = pgTable(
  'salary_changes',
  {
    id: uuid('id').primaryKey(),
    accountId: ownerAccountId(),
    effectiveOn: date('effective_on', { mode: 'string' }).notNull(),
    monthlySalary: text('monthly_salary').notNull(),
    /** One of SALARY_CHANGE_REASONS. */
    reason: text('reason').notNull(),
    note: text('note'),
    /**
     * The job it happened in, when known: a position of the same account (composite foreign key below). The change
     * stays when that job is deleted, only this column becomes null.
     */
    positionId: uuid('position_id'),
    estimated: boolean('estimated').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('salary_changes_account_idx').on(t.accountId, t.effectiveOn),
    // Migration 0002 makes this `ON DELETE SET NULL (position_id)` (Postgres 15+), which drizzle cannot express: a
    // plain SET NULL would null account_id too, which is NOT NULL.
    foreignKey({ name: 'salary_changes_position_fk', columns: [t.accountId, t.positionId], foreignColumns: [positions.accountId, positions.id] }).onDelete(
      'set null',
    ),
    check('salary_changes_reason_allowed', sql`${t.reason} in (${sqlList(SALARY_CHANGE_REASONS)})`),
  ],
);

/** A skill, the year learning started and the level now (1–5). */
export const skills = pgTable(
  'skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    name: text('name').notNull(),
    startedYear: integer('started_year'),
    level: smallint('level').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('skills_account_idx').on(t.accountId),
    check('skills_level_range', sql`${t.level} between ${sql.raw(String(SKILL_LEVEL_MIN))} and ${sql.raw(String(SKILL_LEVEL_MAX))}`),
  ],
);

export const certifications = pgTable(
  'certifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    name: text('name').notNull(),
    issuer: text('issuer'),
    issuedOn: date('issued_on', { mode: 'string' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('certifications_account_idx').on(t.accountId)],
);

/** Small things worth remembering: praise, a finished project, a lesson. */
export const journalEntries = pgTable(
  'journal_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    happenedOn: date('happened_on', { mode: 'string' }).notNull(),
    content: text('content').notNull(),
    tags: text('tags').array().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('journal_entries_account_idx').on(t.accountId, t.happenedOn)],
);
