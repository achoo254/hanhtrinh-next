/**
 * Input schemas of the career data, shared by every way in: the REST routes (career-routes.ts) and, later, the MCP
 * tools. Create schemas require the essential fields; patch schemas take any subset, where `null` clears an optional
 * field and an omitted field stays as it is. No schema has defaults: the repositories fill them on create, so a patch
 * never resets a field it did not name. Unknown keys are refused, so a typo is an error rather than a silent no-op.
 */
import { isSealedText } from '@hanhtrinh/crypto';
import { ACHIEVEMENT_KINDS, CV_THEMES, SALARY_CHANGE_REASONS, SKILL_LEVEL_MAX, SKILL_LEVEL_MIN, WORK_FOLLOW_UP_KINDS, WORK_ITEM_STATUSES, WORK_SYNC_LIMITS, WORK_SYNC_SKIP_MAX, WORK_SYNC_SKIP_TEXT_MAX, WORK_TIME_MINUTES_MAX } from '@hanhtrinh/db';
import { z } from 'zod';

export { ACHIEVEMENT_KINDS, SALARY_CHANGE_REASONS, WORK_FOLLOW_UP_KINDS, WORK_ITEM_STATUSES, WORK_TIME_MINUTES_MAX };

/** Whole VND, kept exact by JavaScript numbers. */
export const moneyAmount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
/** Calendar year of career data. */
export const careerYear = z.number().int().min(1950).max(2100);
/** Earliest and latest date of career data; YYYY-MM-DD strings compare in date order. */
export const DATE_MIN = '1900-01-01';
export const DATE_MAX = '2100-12-31';
export const isoDate = z.iso.date().refine((value) => value >= DATE_MIN && value <= DATE_MAX, { message: 'date-out-of-range' });

const requiredText = (max: number) => z.string().trim().min(1).max(max);
/** Free text that may be cleared: blank becomes null. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === '' ? null : value));

/** Private text shaped like a stored ciphertext is refused: it would be taken for one when read back. */
const notSealed = (value: string): boolean => !isSealedText(value);
const SEALED_REFUSED = { message: 'looks-sealed' };

/** A job's end (null while current) must not come before its start. Dates are YYYY-MM-DD, so strings compare. */
export function datesInOrder(start: string, end: string | null): boolean {
  return end === null || end >= start;
}

// Profile ---------------------------------------------------------------------------------------------------------

/** Lowercase letters, digits and single hyphens between them, 3–30 characters. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MIN = 3;
export const SLUG_MAX = 30;
export const slug = z.string().trim().toLowerCase().min(SLUG_MIN).max(SLUG_MAX).regex(SLUG_PATTERN);

export const HEADLINE_MAX = 200;
export const BIO_MAX = 5000;

/**
 * A change to the translations of a profile text: each language given is set, or removed with null (or blank); a
 * language not given stays as it is. Null as a whole removes every translation. Only `en` and `zh-CN` are accepted.
 */
const translationsPatch = (max: number) => z.strictObject({ en: optionalText(max), 'zh-CN': optionalText(max) }).partial().nullable();
export type TranslationsPatch = z.infer<ReturnType<typeof translationsPatch>>;

/**
 * A change to the translations of a record's shown texts (`fields`, each with the length limit of its original): per
 * language, per field, a text given is set, null (or blank) removes that field, a field or language not given stays.
 * Null for a language removes it, null as a whole removes every translation. Only `en` and `zh-CN` are accepted, and
 * in them only the fields named.
 */
const fieldTranslationsPatch = <S extends Record<string, z.ZodType>>(fields: S) => {
  const texts = z.strictObject(fields).partial().nullable();
  return z.strictObject({ en: texts, 'zh-CN': texts }).partial().nullable();
};

export const ProfileUpdate = z
  .strictObject({
    slug,
    displayName: optionalText(100),
    headline: optionalText(HEADLINE_MAX),
    bio: optionalText(BIO_MAX),
    headlineTranslations: translationsPatch(HEADLINE_MAX),
    bioTranslations: translationsPatch(BIO_MAX),
    cvPublic: z.boolean(),
    showPositions: z.boolean(),
    showSkills: z.boolean(),
    showCertifications: z.boolean(),
    showBio: z.boolean(),
    showAchievements: z.boolean(),
    showArt: z.boolean(),
    cvTheme: z.enum(CV_THEMES),
    cvIndexable: z.boolean(),
  })
  .partial();
export type ProfileUpdate = z.infer<typeof ProfileUpdate>;

/**
 * The text a job, project or achievement shows on the public CV instead of its own (packages/db/src/cv-text.ts).
 * Written as a whole: a new value replaces the old one, translations included; null removes it.
 */
const cvText = (titleMax: number) => {
  const texts = z.strictObject({ title: requiredText(titleMax), description: requiredText(5000) }).partial();
  return z
    .strictObject({
      title: requiredText(titleMax),
      description: optionalText(5000).default(null),
      translations: z.strictObject({ en: texts, 'zh-CN': texts }).partial().nullable().default(null),
    })
    .nullable();
};

// Positions and their achievements ---------------------------------------------------------------------------------

const positionFields = z.strictObject({
  company: requiredText(200),
  title: requiredText(200),
  startDate: isoDate,
  endDate: isoDate.nullable(),
  description: optionalText(5000),
  /** The field of work (ngành); it sets the scene of the job's AI picture. */
  industry: optionalText(80),
  leaveReason: optionalText(2000),
  /** The dates are remembered only roughly. */
  estimated: z.boolean(),
  translations: fieldTranslationsPatch({ title: optionalText(200), description: optionalText(5000) }),
  cvShown: z.boolean(),
  cvText: cvText(200),
});
export const PositionCreate = positionFields
  .partial()
  .required({ company: true, title: true, startDate: true })
  .refine((p) => datesInOrder(p.startDate, p.endDate ?? null), { path: ['endDate'], message: 'end-before-start' });
export const PositionPatch = positionFields.partial();
export type PositionCreate = z.infer<typeof PositionCreate>;
export type PositionPatch = z.infer<typeof PositionPatch>;

const achievementFields = z.strictObject({
  kind: z.enum(ACHIEVEMENT_KINDS),
  title: requiredText(300),
  description: optionalText(5000),
  achievedOn: isoDate.nullable(),
  translations: fieldTranslationsPatch({ title: optionalText(300), description: optionalText(5000) }),
  cvShown: z.boolean(),
  cvText: cvText(300),
});
export const AchievementCreate = achievementFields.partial().required({ kind: true, title: true });
export const AchievementPatch = achievementFields.partial();
export type AchievementCreate = z.infer<typeof AchievementCreate>;
export type AchievementPatch = z.infer<typeof AchievementPatch>;

// Income --------------------------------------------------------------------------------------------------------------

/** One year's income, each amount actual and target. Upserted by year: omitted amounts keep their value. */
export const IncomeYearUpsert = z
  .strictObject({
    grossActual: moneyAmount.nullable(),
    grossTarget: moneyAmount.nullable(),
    netActual: moneyAmount.nullable(),
    netTarget: moneyAmount.nullable(),
    bonusActual: moneyAmount.nullable(),
    bonusTarget: moneyAmount.nullable(),
    sideActual: moneyAmount.nullable(),
    sideTarget: moneyAmount.nullable(),
    /** The amounts are remembered only roughly. */
    estimated: z.boolean(),
  })
  .partial();
export type IncomeYearUpsert = z.infer<typeof IncomeYearUpsert>;

const salaryChangeFields = z.strictObject({
  effectiveOn: isoDate,
  monthlySalary: moneyAmount,
  reason: z.enum(SALARY_CHANGE_REASONS),
  note: optionalText(1000).refine((value) => value === null || notSealed(value), SEALED_REFUSED),
  /** The job it happened in; must be one of the account's own positions. */
  positionId: z.uuid().nullable(),
  estimated: z.boolean(),
});
export const SalaryChangeCreate = salaryChangeFields.partial().required({ effectiveOn: true, monthlySalary: true, reason: true });
export const SalaryChangePatch = salaryChangeFields.partial();
export type SalaryChangeCreate = z.infer<typeof SalaryChangeCreate>;
export type SalaryChangePatch = z.infer<typeof SalaryChangePatch>;

// Skills and certifications --------------------------------------------------------------------------------------------

const skillFields = z.strictObject({
  name: requiredText(100),
  startedYear: careerYear.nullable(),
  level: z.number().int().min(SKILL_LEVEL_MIN).max(SKILL_LEVEL_MAX),
  translations: fieldTranslationsPatch({ name: optionalText(100) }),
});
export const SkillCreate = skillFields.partial().required({ name: true, level: true });
export const SkillPatch = skillFields.partial();
export type SkillCreate = z.infer<typeof SkillCreate>;
export type SkillPatch = z.infer<typeof SkillPatch>;

const certificationFields = z.strictObject({
  name: requiredText(200),
  issuer: optionalText(200),
  issuedOn: isoDate.nullable(),
  translations: fieldTranslationsPatch({ name: optionalText(200), issuer: optionalText(200) }),
});
export const CertificationCreate = certificationFields.partial().required({ name: true });
export const CertificationPatch = certificationFields.partial();
export type CertificationCreate = z.infer<typeof CertificationCreate>;
export type CertificationPatch = z.infer<typeof CertificationPatch>;

// Journal --------------------------------------------------------------------------------------------------------------

/** Tags, trimmed and without duplicates. */
const journalTags = z
  .array(requiredText(40))
  .max(20)
  .transform((tags) => [...new Set(tags)]);
const journalFields = z.strictObject({
  happenedOn: isoDate,
  content: requiredText(5000).refine(notSealed, SEALED_REFUSED),
  tags: journalTags,
  showOnTimeline: z.boolean(),
});
export const JournalCreate = journalFields.partial().required({ happenedOn: true, content: true });
export const JournalPatch = journalFields.partial();
export type JournalCreate = z.infer<typeof JournalCreate>;
export type JournalPatch = z.infer<typeof JournalPatch>;

// Work in progress -----------------------------------------------------------------------------------------------------

const workItemFields = z.strictObject({
  title: requiredText(300).refine(notSealed, SEALED_REFUSED),
  note: optionalText(5000).refine((value) => value === null || notSealed(value), SEALED_REFUSED),
  /** The project it belongs to, e.g. a product name. */
  project: optionalText(100).refine((value) => value === null || notSealed(value), SEALED_REFUSED),
  status: z.enum(WORK_ITEM_STATUSES),
  /** The job it is done in; must be one of the account's own positions. */
  positionId: z.uuid().nullable(),
  startedOn: isoDate.nullable(),
  /** When it should be finished. */
  dueOn: isoDate.nullable(),
  /** The day it was picked as a focus; today's date makes it today's focus. */
  focusOn: isoDate.nullable(),
  /** What holds it up; null when nothing does. */
  blocker: optionalText(1000).refine((value) => value === null || notSealed(value), SEALED_REFUSED),
  /** When it was finished; filled with today when the status becomes `done` without it, cleared when it leaves `done`. */
  doneOn: isoDate.nullable(),
});
export const WorkItemCreate = workItemFields
  .partial()
  .required({ title: true })
  .refine((w) => w.doneOn == null || w.startedOn == null || w.doneOn >= w.startedOn, { path: ['doneOn'], message: 'done-before-start' });
export const WorkItemPatch = workItemFields.partial();
export type WorkItemCreate = z.infer<typeof WorkItemCreate>;
export type WorkItemPatch = z.infer<typeof WorkItemPatch>;

/** Turns a finished piece of work into a project or achievement of its job. */
export const WorkItemPromote = z.strictObject({ kind: z.enum(ACHIEVEMENT_KINDS) });
export type WorkItemPromote = z.infer<typeof WorkItemPromote>;

/** Time spent on a work item on one day. */
const workTimeFields = z.strictObject({
  workItemId: z.uuid(),
  spentOn: isoDate,
  minutes: z.number().int().min(1).max(WORK_TIME_MINUTES_MAX),
});
export const WorkTimeCreate = workTimeFields;
export const WorkTimePatch = workTimeFields.partial();
export type WorkTimeCreate = z.infer<typeof WorkTimeCreate>;
export type WorkTimePatch = z.infer<typeof WorkTimePatch>;

/** One setting of the time logging from Claude Code, a whole number in its WORK_SYNC_LIMITS range; null: the default. */
const workSyncValue = (key: keyof typeof WORK_SYNC_LIMITS) => {
  const [min, max] = WORK_SYNC_LIMITS[key];
  return z.number().int().min(min).max(max).nullable();
};
/** A change to the settings: a value given is set, null goes back to the default, a setting left out stays. */
export const WorkSyncUpdate = z
  .strictObject({
    idleGapMinutes: workSyncValue('idleGapMinutes'),
    settledAfterMinutes: workSyncValue('settledAfterMinutes'),
    scanDays: workSyncValue('scanDays'),
    minLogMinutes: workSyncValue('minLogMinutes'),
    /** Folder fragments whose sessions are never counted; the whole list is replaced, null or [] empties it. */
    skipFolders: z.array(z.string().trim().min(1).max(WORK_SYNC_SKIP_TEXT_MAX)).max(WORK_SYNC_SKIP_MAX).nullable(),
  })
  .partial();
export type WorkSyncUpdate = z.infer<typeof WorkSyncUpdate>;

/** A decision, meeting or task to follow up; open until `doneOn` is set. */
const workFollowUpFields = z.strictObject({
  kind: z.enum(WORK_FOLLOW_UP_KINDS),
  title: requiredText(300).refine(notSealed, SEALED_REFUSED),
  note: optionalText(5000).refine((value) => value === null || notSealed(value), SEALED_REFUSED),
  /** The work item it belongs to; must be one of the account's own. */
  workItemId: z.uuid().nullable(),
  happenedOn: isoDate,
  dueOn: isoDate.nullable(),
  doneOn: isoDate.nullable(),
});
export const WorkFollowUpCreate = workFollowUpFields.partial().required({ kind: true, title: true, happenedOn: true });
export const WorkFollowUpPatch = workFollowUpFields.partial();
export type WorkFollowUpCreate = z.infer<typeof WorkFollowUpCreate>;
export type WorkFollowUpPatch = z.infer<typeof WorkFollowUpPatch>;
