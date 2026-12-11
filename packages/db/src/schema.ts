import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { CvText } from './cv-text';
import type { AchievementTranslations, CertificationTranslations, PositionTranslations, SkillTranslations, Translations } from './translations';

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

/** The two colour themes of the public CV: warm paper, or dark ink. */
export const CV_THEMES = ['paper', 'ink'] as const;

/** One per account, made on first visit. `slug` is the address of the public CV (`/@slug`), off by default. */
export const profiles = pgTable('profiles', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  slug: text('slug').notNull().unique(),
  displayName: text('display_name'),
  headline: text('headline'),
  bio: text('bio'),
  /** The headline and bio in English and Simplified Chinese, for the public CV: `{"en"?, "zh-CN"?}`, null when none. */
  headlineTranslations: jsonb('headline_translations').$type<Translations>(),
  bioTranslations: jsonb('bio_translations').$type<Translations>(),
  /** The public CV as a whole, then each section it may show. Income, roadmap and journal are never public. */
  cvPublic: boolean('cv_published').notNull().default(false),
  /**
   * The switch of releases that showed a CV without its owner's approval. Always off and never written, so going back
   * to such a release shows no CV.
   */
  unapprovedCvPublic: boolean('cv_public').notNull().default(false),
  showPositions: boolean('show_positions').notNull().default(false),
  showSkills: boolean('show_skills').notNull().default(false),
  showCertifications: boolean('show_certifications').notNull().default(false),
  /** Headline and bio; achievements of the jobs shown; the AI-painted pictures of the jobs shown. */
  showBio: boolean('show_bio').notNull().default(false),
  showAchievements: boolean('show_achievements').notNull().default(false),
  showArt: boolean('show_art').notNull().default(false),
  /** One of CV_THEMES. */
  cvTheme: text('cv_theme').notNull().default('paper'),
  /** Off: the public CV asks search engines not to index it. */
  cvIndexable: boolean('cv_indexable').notNull().default(false),
  /** The owner's changes to WORK_SYNC_DEFAULTS, for logging time from Claude Code; null or a missing key: the default. */
  workSync: jsonb('work_sync').$type<Partial<WorkSyncSettings>>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [check('profiles_cv_theme_allowed', sql`${t.cvTheme} in (${sqlList(CV_THEMES)})`)]);

/**
 * The owner's review of their public CV. `/@slug` shows only `approved`, the exact content they approved on the web
 * (less what they removed since); null means nothing is approved. Written only by the web session's review routes
 * and by removals, never from what an MCP tool sends. `bannedTerms` are the owner's private words that stop approval.
 */
export const cvReviews = pgTable('cv_reviews', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  approved: jsonb('approved').$type<unknown>(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  bannedTerms: jsonb('banned_terms').$type<readonly string[]>().notNull().default([]),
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
    /** The field of work (ngành), e.g. pharmaceuticals or cybersecurity; it sets the scene of the job's picture. */
    industry: text('industry'),
    leaveReason: text('leave_reason'),
    estimated: boolean('estimated').notNull().default(false),
    /** Title and description in English and Simplified Chinese, for the public CV; null when none. */
    translations: jsonb('translations').$type<PositionTranslations>(),
    /** Chosen for the public CV; hidden until the owner picks it. */
    cvShown: boolean('cv_shown').notNull().default(false),
    /** What the public CV shows instead of title, description and translations; null shows those. */
    cvText: jsonb('cv_text').$type<CvText>(),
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
    /** Title and description in English and Simplified Chinese, for the public CV; null when none. */
    translations: jsonb('translations').$type<AchievementTranslations>(),
    /** Chosen for the public CV, with its job; hidden until the owner picks it. */
    cvShown: boolean('cv_shown').notNull().default(false),
    /** What the public CV shows instead of title, description and translations; null shows those. */
    cvText: jsonb('cv_text').$type<CvText>(),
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
    /** The name in English and Simplified Chinese, for the public CV; null when none. */
    translations: jsonb('translations').$type<SkillTranslations>(),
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
    /** Name and issuer in English and Simplified Chinese, for the public CV; null when none. */
    translations: jsonb('translations').$type<CertificationTranslations>(),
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
    /** Off for reference notes: they stay in the journal, not among the year's moments on the timeline. */
    showOnTimeline: boolean('show_on_timeline').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('journal_entries_account_idx').on(t.accountId, t.happenedOn)],
);

// Work in progress ------------------------------------------------------------------------------------------------------

/** Where a piece of work stands: being done, put aside for now, or finished. */
export const WORK_ITEM_STATUSES = ['doing', 'paused', 'done'] as const;

/**
 * A piece of work the person is doing now, so they (and their AI) can see what is on their plate. Title and note are
 * private text, sealed like the journal and bound to the row, so the id is made before the insert. Never on the
 * public CV; a finished one can become a project or achievement of its job (`achievementId`).
 */
export const workItems = pgTable(
  'work_items',
  {
    id: uuid('id').primaryKey(),
    accountId: ownerAccountId(),
    /**
     * The job it is done in, when known: a position of the same account (composite foreign key below). The item stays
     * when that job is deleted, only this column becomes null.
     */
    positionId: uuid('position_id'),
    title: text('title').notNull(),
    note: text('note'),
    /** The project it belongs to (e.g. a product name), private text; items of one project are grouped by it. */
    project: text('project'),
    /** One of WORK_ITEM_STATUSES. */
    status: text('status').notNull(),
    startedOn: date('started_on', { mode: 'string' }),
    /** When it should be finished; an unfinished item past it is late. */
    dueOn: date('due_on', { mode: 'string' }),
    /** The day it was picked as a focus: it is "today's focus" while this is today (Vietnam). */
    focusOn: date('focus_on', { mode: 'string' }),
    /** What is holding it up, private text; an unfinished item with one is blocked. */
    blocker: text('blocker'),
    /** When it was finished; set while `done`. */
    doneOn: date('done_on', { mode: 'string' }),
    /** The project or achievement made from it. Not a foreign key: deleting that record leaves this history. */
    achievementId: uuid('achievement_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('work_items_account_idx').on(t.accountId, t.status),
    unique('work_items_account_id_id_unique').on(t.accountId, t.id),
    // Migration 0019 makes this `ON DELETE SET NULL (position_id)`, as for salary_changes_position_fk.
    foreignKey({ name: 'work_items_position_fk', columns: [t.accountId, t.positionId], foreignColumns: [positions.accountId, positions.id] }).onDelete('set null'),
    check('work_items_status_allowed', sql`${t.status} in (${sqlList(WORK_ITEM_STATUSES)})`),
    check('work_items_dates_in_order', sql`${t.doneOn} is null or ${t.startedOn} is null or ${t.doneOn} >= ${t.startedOn}`),
  ],
);

/** Minutes one entry of time may hold: a whole day at most. */
export const WORK_TIME_MINUTES_MAX = 1440;

/**
 * How time is logged from Claude Code sessions (scripts/claude-work-sync.ts): a pause longer than `idleGapMinutes` is
 * not counted, a session is logged once quiet for `settledAfterMinutes` (or the day is over), transcripts of the last
 * `scanDays` days are read, a share under `minLogMinutes` waits until it grows, and a session whose folder contains one
 * of `skipFolders` is never counted.
 */
export interface WorkSyncSettings {
  readonly idleGapMinutes: number;
  readonly settledAfterMinutes: number;
  readonly scanDays: number;
  readonly minLogMinutes: number;
  readonly skipFolders: readonly string[];
}
export type WorkSyncNumberKey = Exclude<keyof WorkSyncSettings, 'skipFolders'>;
export const WORK_SYNC_DEFAULTS: WorkSyncSettings = { idleGapMinutes: 10, settledAfterMinutes: 20, scanDays: 3, minLogMinutes: 5, skipFolders: [] };
/** How many folder fragments `skipFolders` holds at most, and how long each may be. */
export const WORK_SYNC_SKIP_MAX = 20;
export const WORK_SYNC_SKIP_TEXT_MAX = 200;
/** The lowest and highest value each number setting takes. */
export const WORK_SYNC_LIMITS: Readonly<Record<WorkSyncNumberKey, readonly [number, number]>> = {
  idleGapMinutes: [1, 120],
  settledAfterMinutes: [5, 240],
  scanDays: [1, 30],
  minLogMinutes: [1, 60],
};

/**
 * Time spent on a work item on one day, so the person sees where their time goes (by job and by project). Removed with
 * its item.
 */
export const workTimeEntries = pgTable(
  'work_time_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    workItemId: uuid('work_item_id').notNull(),
    spentOn: date('spent_on', { mode: 'string' }).notNull(),
    minutes: integer('minutes').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('work_time_entries_account_idx').on(t.accountId, t.spentOn),
    foreignKey({ name: 'work_time_entries_item_fk', columns: [t.accountId, t.workItemId], foreignColumns: [workItems.accountId, workItems.id] }).onDelete('cascade'),
    check('work_time_entries_minutes_range', sql`${t.minutes} between 1 and ${sql.raw(String(WORK_TIME_MINUTES_MAX))}`),
  ],
);

/** What a follow-up records: a decision taken, a meeting held, or a task to chase. */
export const WORK_FOLLOW_UP_KINDS = ['decision', 'meeting', 'task'] as const;

/**
 * A decision, meeting or task that needs following up, open until `doneOn` is set. Title and note are private text
 * bound to the row. It may name the work item it belongs to; deleting that item keeps the follow-up.
 */
export const workFollowUps = pgTable(
  'work_follow_ups',
  {
    id: uuid('id').primaryKey(),
    accountId: ownerAccountId(),
    workItemId: uuid('work_item_id'),
    /** One of WORK_FOLLOW_UP_KINDS. */
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    note: text('note'),
    /** When it was decided, met or noted. */
    happenedOn: date('happened_on', { mode: 'string' }).notNull(),
    dueOn: date('due_on', { mode: 'string' }),
    doneOn: date('done_on', { mode: 'string' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('work_follow_ups_account_idx').on(t.accountId, t.doneOn),
    // The migration makes this `ON DELETE SET NULL (work_item_id)`, as for work_items_position_fk.
    foreignKey({ name: 'work_follow_ups_item_fk', columns: [t.accountId, t.workItemId], foreignColumns: [workItems.accountId, workItems.id] }).onDelete('set null'),
    check('work_follow_ups_kind_allowed', sql`${t.kind} in (${sqlList(WORK_FOLLOW_UP_KINDS)})`),
  ],
);

// Roadmap ---------------------------------------------------------------------------------------------------------------

/** How far ahead a goal looks, in years. */
export const GOAL_HORIZONS = [1, 3, 5] as const;
/** What a goal is measured by: a job title, an income, a skill level, or (other) its own milestones. */
export const GOAL_KINDS = ['position', 'income', 'skill', 'other'] as const;
/** Which yearly income an income goal is measured on. */
export const GOAL_INCOME_FIELDS = ['net', 'gross'] as const;
export const MILESTONE_STATUSES = ['todo', 'done', 'dropped'] as const;

/**
 * A goal for a target year. Its criterion lives in the columns of its kind (the others stay null): `income` names
 * the income field and a threshold, encrypted like every amount (so the id is made by the server, the ciphertext is
 * bound to it); `position` a job title; `skill` a skill name and level. `other` is measured by its milestones.
 */
export const goals = pgTable(
  'goals',
  {
    id: uuid('id').primaryKey(),
    accountId: ownerAccountId(),
    /** One of GOAL_HORIZONS. */
    horizon: smallint('horizon').notNull(),
    targetYear: integer('target_year').notNull(),
    /** One of GOAL_KINDS. */
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    /** One of GOAL_INCOME_FIELDS. */
    incomeField: text('income_field'),
    incomeThreshold: text('income_threshold'),
    positionTitle: text('position_title'),
    skillName: text('skill_name'),
    skillLevel: smallint('skill_level'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('goals_account_idx').on(t.accountId, t.targetYear),
    // Target of the composite foreign keys below: milestones and carry-overs only name a goal of their own account.
    unique('goals_account_id_id_unique').on(t.accountId, t.id),
    check('goals_horizon_allowed', sql`${t.horizon} in (${sql.raw(GOAL_HORIZONS.join(', '))})`),
    check('goals_kind_allowed', sql`${t.kind} in (${sqlList(GOAL_KINDS)})`),
    check('goals_income_field_allowed', sql`${t.incomeField} is null or ${t.incomeField} in (${sqlList(GOAL_INCOME_FIELDS)})`),
    check(
      'goals_skill_level_range',
      sql`${t.skillLevel} is null or ${t.skillLevel} between ${sql.raw(String(SKILL_LEVEL_MIN))} and ${sql.raw(String(SKILL_LEVEL_MAX))}`,
    ),
    check(
      'goals_criteria_present',
      sql`(${t.kind} <> 'income' or (${t.incomeField} is not null and ${t.incomeThreshold} is not null))
        and (${t.kind} <> 'position' or ${t.positionTitle} is not null)
        and (${t.kind} <> 'skill' or (${t.skillName} is not null and ${t.skillLevel} is not null))`,
    ),
  ],
);

/** A step towards a goal, due on a date. */
export const milestones = pgTable(
  'milestones',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    /** A goal of the same account (composite foreign key below); deleting it deletes its milestones. */
    goalId: uuid('goal_id').notNull(),
    title: text('title').notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    /** One of MILESTONE_STATUSES. */
    status: text('status').notNull(),
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('milestones_account_due_idx').on(t.accountId, t.dueOn),
    index('milestones_goal_idx').on(t.accountId, t.goalId),
    foreignKey({ name: 'milestones_goal_fk', columns: [t.accountId, t.goalId], foreignColumns: [goals.accountId, goals.id] }).onDelete('cascade'),
    check('milestones_status_allowed', sql`${t.status} in (${sqlList(MILESTONE_STATUSES)})`),
  ],
);

/** A goal moved to the next year because it was not reached in time, and why. */
export const goalCarryOvers = pgTable(
  'goal_carry_overs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    goalId: uuid('goal_id').notNull(),
    fromYear: integer('from_year').notNull(),
    toYear: integer('to_year').notNull(),
    reason: text('reason').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('goal_carry_overs_goal_idx').on(t.accountId, t.goalId),
    foreignKey({ name: 'goal_carry_overs_goal_fk', columns: [t.accountId, t.goalId], foreignColumns: [goals.accountId, goals.id] }).onDelete('cascade'),
    check('goal_carry_overs_years_in_order', sql`${t.toYear} > ${t.fromYear}`),
  ],
);

// Personal access tokens -----------------------------------------------------------------------------------------------

/** What a personal token may do over MCP: read the career data, or read and write it. */
export const TOKEN_SCOPES = ['read', 'read_write'] as const;

/**
 * A token a person makes to connect their own AI (Claude Code) over MCP: `ht_` and 256 random bits, shown once when
 * made. Only its sha256 is stored, plus the last four characters to tell tokens apart. A revoked token never works
 * again and is no longer listed; an account keeps only its latest few revoked rows.
 */
export const personalTokens = pgTable(
  'personal_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    name: text('name').notNull(),
    /** One of TOKEN_SCOPES. */
    scope: text('scope').notNull(),
    /** May see and change amounts (income, salary, income goals); only when the person ticked it. */
    canReadMoney: boolean('can_read_money').notNull().default(false),
    /** Stops working from then on; null never expires (tokens made before expiry existed, or chosen so). */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** Hex sha256 of the whole token: a database leak hands out no live token. */
    tokenHash: text('token_hash').notNull().unique(),
    last4: text('last4').notNull(),
    createdAt: createdAt(),
    /** Updated at most once a minute, so a busy agent does not write on every call. */
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    index('personal_tokens_account_idx').on(t.accountId),
    check('personal_tokens_scope_allowed', sql`${t.scope} in (${sqlList(TOKEN_SCOPES)})`),
  ],
);

// AI artwork -----------------------------------------------------------------------------------------------------------

/** An artwork job draws a still picture (of a job or a year) or a short recap clip of a year. */
export const ART_KINDS = ['image', 'clip'] as const;
/**
 * `pending` waits for its drawer; `working` is claimed with a lease; `done` has its file; `failed` gave up after
 * ART_MAX_ATTEMPTS tries (and does not count against the quota); `replaced` was done until a newer result of the same
 * subject took its place: its file is deleted, the row stays so the PC quota still counts that drawing.
 */
export const ART_JOB_STATUSES = ['pending', 'working', 'done', 'failed', 'replaced'] as const;
/**
 * Who makes a job's file: `pc` the owner's PC agent (only for the accounts of ART_PC_ACCOUNT_IDS), `openai` or
 * `gemini` the server's worker with the person's own API key, `upload` the person's own picture (done when made).
 */
export const ART_ENGINES = ['pc', 'openai', 'gemini', 'upload'] as const;
/** Image services a person may add their own API key for. */
export const AI_KEY_PROVIDERS = ['openai', 'gemini'] as const;

/**
 * One per account that uploaded a portrait. The portrait and the character reference (the first picture drawn from
 * it, so later pictures keep the same face) are files under the server's ART_DIR; this row says which exist.
 */
export const artProfiles = pgTable('art_profiles', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  /** Media type of the portrait file; null once it was deleted (drawn and not kept, or removed by the person). */
  portraitMime: text('portrait_mime'),
  portraitUploadedAt: timestamp('portrait_uploaded_at', { withTimezone: true }),
  /** Keep the portrait after the pictures are drawn (off: it is deleted once no job waits for it). */
  keepPortrait: boolean('keep_portrait').notNull().default(false),
  /** Media type of the character reference file; null until a first picture is drawn from the current portrait. */
  referenceMime: text('reference_mime'),
  updatedAt: updatedAt(),
});

export const artJobs = pgTable(
  'art_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    /** One of ART_KINDS. */
    kind: text('kind').notNull(),
    /** The job a picture is of; null for a picture or clip of a whole year. */
    positionId: uuid('position_id'),
    /** The year a picture or clip is of; null for a picture of a job. */
    year: smallint('year'),
    /** One of ART_JOB_STATUSES. */
    status: text('status').notNull(),
    /** One of ART_ENGINES; jobs from before engines existed were all for the PC. */
    engine: text('engine').notNull().default('pc'),
    /** Claims so far; the agent quotes it back, so a late answer from an expired claim is refused. */
    attempts: smallint('attempts').notNull().default(0),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    prompt: text('prompt').notNull(),
    seed: integer('seed').notNull(),
    /** Last failure reported by the agent (never user data). */
    error: text('error'),
    /** Media type of the result file, once done. */
    resultMime: text('result_mime'),
    createdAt: createdAt(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('art_jobs_account_idx').on(t.accountId, t.createdAt),
    index('art_jobs_queue_idx').on(t.status, t.engine, t.createdAt),
    foreignKey({ name: 'art_jobs_position_fk', columns: [t.accountId, t.positionId], foreignColumns: [positions.accountId, positions.id] }).onDelete('cascade'),
    check('art_jobs_kind_allowed', sql`${t.kind} in (${sqlList(ART_KINDS)})`),
    check('art_jobs_status_allowed', sql`${t.status} in (${sqlList(ART_JOB_STATUSES)})`),
    check('art_jobs_engine_allowed', sql`${t.engine} in (${sqlList(ART_ENGINES)})`),
    // Clips are only made on the PC.
    check('art_jobs_clip_on_pc', sql`${t.kind} = 'image' or ${t.engine} = 'pc'`),
    // A picture is of a job or of a year, never both; a clip is always of a year.
    check('art_jobs_one_subject', sql`(${t.positionId} is null) <> (${t.year} is null) and (${t.kind} = 'image' or ${t.year} is not null)`),
    // One waiting or running job per subject, so a double click cannot spend the quota twice.
    uniqueIndex('art_jobs_one_active_per_subject')
      .on(t.accountId, t.kind, sql`coalesce(${t.positionId}::text, ${t.year}::text)`)
      .where(sql`${t.status} in ('pending', 'working')`),
  ],
);

/**
 * The person's own API key for an image service (one per account), so the server draws their pictures with it. The key
 * is a ciphertext of @hanhtrinh/crypto's SecretCipher (MONEY_KEYS, a subkey per account, bound to this table and
 * column); only its last four characters are ever shown back.
 */
export const artAiKeys = pgTable(
  'art_ai_keys',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    /** One of AI_KEY_PROVIDERS. */
    provider: text('provider').notNull(),
    keySealed: text('key_sealed').notNull(),
    last4: text('last4').notNull(),
    createdAt: createdAt(),
  },
  (t) => [check('art_ai_keys_provider_allowed', sql`${t.provider} in (${sqlList(AI_KEY_PROVIDERS)})`)],
);

// Reminders ------------------------------------------------------------------------------------------------------------

/**
 * The private Telegram chat an account receives its reminders in. `chatId` is null after the bot was blocked
 * (Telegram answered 403): the link is gone, and `lostAt` tells the app to suggest linking again.
 */
export const telegramLinks = pgTable('telegram_links', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  chatId: text('chat_id'),
  linkedAt: timestamp('linked_at', { withTimezone: true }),
  lostAt: timestamp('lost_at', { withTimezone: true }),
});

/** A one-time code behind the `t.me/<bot>?start=<code>` button: only its sha256 is kept, valid 10 minutes. */
export const telegramLinkCodes = pgTable(
  'telegram_link_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    accountId: ownerAccountId(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('telegram_link_codes_account_idx').on(t.accountId)],
);

/** One row per account and reminder period (`2026-Q4`, `2027-new-year`): a reminder is sent at most once. */
export const reminderSends = pgTable(
  'reminder_sends',
  {
    accountId: ownerAccountId(),
    period: text('period').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.period] })],
);

/** In-app banners a person closed, by banner id (a period, or `telegram-lost`). */
export const bannerDismissals = pgTable(
  'banner_dismissals',
  {
    accountId: ownerAccountId(),
    bannerId: text('banner_id').notNull(),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.bannerId] })],
);

// Skill assessments ----------------------------------------------------------------------------------------------------

export const RECOMMENDATION_KINDS = ['learn', 'change', 'try'] as const;
export const RECOMMENDATION_STATUSES = ['new', 'accepted', 'dismissed', 'done'] as const;

/**
 * An assessment the person's own AI wrote through MCP (the app never calls a model). Its parts are fixed once saved,
 * so they are kept as JSON checked by the server's zod schema: `domains` (area, level 1–5, judgement, evidence ids),
 * `points` (strength or gap), `trends` (each with its sources and dates). Recommendations change status, so they have
 * their own table. Never shown on the public CV.
 */
export const assessments = pgTable(
  'assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    /** The model the AI says it is (free text, for the history). */
    model: text('model').notNull(),
    /** The field or role assessed, e.g. "Backend engineer". */
    role: text('role').notNull(),
    summary: text('summary').notNull(),
    domains: jsonb('domains').notNull(),
    points: jsonb('points').notNull(),
    trends: jsonb('trends').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('assessments_account_idx').on(t.accountId, t.createdAt), unique('assessments_account_id_id_unique').on(t.accountId, t.id)],
);

export const recommendations = pgTable(
  'recommendations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: ownerAccountId(),
    assessmentId: uuid('assessment_id').notNull(),
    /** One of RECOMMENDATION_KINDS. */
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    /** Why, tied to a trend or a gap. */
    reason: text('reason').notNull(),
    /** 1 (most important) to 3. */
    priority: smallint('priority').notNull(),
    /** Suggested resources: [{title, url}]. */
    resources: jsonb('resources').notNull(),
    /** The goal the AI suggests making of it: {skillName?, skillLevel?, targetYear, milestones: [{title, dueOn}]}. */
    goalSuggestion: jsonb('goal_suggestion'),
    /** One of RECOMMENDATION_STATUSES. */
    status: text('status').notNull(),
    /** Why the person dismissed it; the AI reads it at the next assessment. */
    dismissReason: text('dismiss_reason'),
    /** The goal made from it. Not a foreign key: deleting the goal leaves the recommendation's history. */
    goalId: uuid('goal_id'),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('recommendations_account_idx').on(t.accountId, t.status),
    foreignKey({ name: 'recommendations_assessment_fk', columns: [t.accountId, t.assessmentId], foreignColumns: [assessments.accountId, assessments.id] }).onDelete('cascade'),
    check('recommendations_kind_allowed', sql`${t.kind} in (${sqlList(RECOMMENDATION_KINDS)})`),
    check('recommendations_status_allowed', sql`${t.status} in (${sqlList(RECOMMENDATION_STATUSES)})`),
    check('recommendations_priority_range', sql`${t.priority} between 1 and 3`),
  ],
);
