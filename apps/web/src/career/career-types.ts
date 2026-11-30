/**
 * The career data as the API sends it (apps/server/src/career), read defensively: a body that does not have the
 * expected shape is an ApiError `malformed` rather than a crash deep inside a component. Money amounts are whole VND;
 * an amount or a private text the server could not decrypt comes back null, marked on its item. The public CV is read by
 * public-cv-types.ts.
 */
import { bool, int, intOrNull, malformed, oneOf, record, str, strOrNull } from './read-json';
import {
  ACHIEVEMENT_TRANSLATED_FIELDS,
  CERTIFICATION_TRANSLATED_FIELDS,
  POSITION_TRANSLATED_FIELDS,
  readFieldTranslations,
  SKILL_TRANSLATED_FIELDS,
  readTranslations,
  type AchievementTranslations,
  type CertificationTranslations,
  type FieldTranslations,
  type PositionTranslations,
  type SkillTranslations,
  type Translations,
} from './translations';

export const ACHIEVEMENT_KINDS = ['project', 'achievement'] as const;
export type AchievementKind = (typeof ACHIEVEMENT_KINDS)[number];
export const SALARY_CHANGE_REASONS = ['joined', 'raise', 'promotion', 'other'] as const;
export type SalaryChangeReason = (typeof SALARY_CHANGE_REASONS)[number];
export const SKILL_LEVELS = [1, 2, 3, 4, 5] as const;
/** Calendar years of career data the API accepts. */
export const YEAR_MIN = 1950;
export const YEAR_MAX = 2100;

/** The two looks of the public CV: warm light paper, or dark ink. */
export const CV_THEMES = ['paper', 'ink'] as const;
export type CvTheme = (typeof CV_THEMES)[number];

/** The sections of the public CV a person switches on one by one (the CV itself with `cvPublic`). */
export const CV_SECTIONS = ['showBio', 'showPositions', 'showAchievements', 'showSkills', 'showCertifications', 'showArt'] as const;
export type CvSection = (typeof CV_SECTIONS)[number];

export type Profile = {
  readonly slug: string;
  readonly displayName: string | null;
  readonly headline: string | null;
  readonly bio: string | null;
  /** English and Simplified Chinese versions of headline and bio for the public CV; null when none. */
  readonly headlineTranslations: Translations | null;
  readonly bioTranslations: Translations | null;
  /** The page `/@slug` answers only while this is on. */
  readonly cvPublic: boolean;
  readonly cvTheme: CvTheme;
  /** Search engines may index the page (no `noindex`). */
  readonly cvIndexable: boolean;
} & { readonly [K in CvSection]: boolean };

export interface CvText {
  readonly title: string;
  readonly description: string | null;
  readonly translations: FieldTranslations<'title' | 'description'> | null;
}

export interface Achievement {
  readonly id: string;
  readonly positionId: string;
  readonly kind: AchievementKind;
  readonly title: string;
  readonly description: string | null;
  readonly achievedOn: string | null;
  /** English and Simplified Chinese title and description for the public CV; null when none. */
  readonly translations: AchievementTranslations | null;
  /** Picked for the public CV. */
  readonly cvShown: boolean;
  /** What the public CV shows instead of title, description and translations. */
  readonly cvText: CvText | null;
}

export interface Position {
  readonly id: string;
  readonly company: string;
  readonly title: string;
  /** YYYY-MM-DD. */
  readonly startDate: string;
  /** Null while it is the current job. */
  readonly endDate: string | null;
  readonly description: string | null;
  /** The field of work (ngành); it sets the scene of the job's AI picture. */
  readonly industry: string | null;
  readonly leaveReason: string | null;
  readonly estimated: boolean;
  /** English and Simplified Chinese title and description for the public CV; null when none. */
  readonly translations: PositionTranslations | null;
  /** Picked for the public CV. */
  readonly cvShown: boolean;
  /** What the public CV shows instead of title, description and translations. */
  readonly cvText: CvText | null;
  readonly achievements: readonly Achievement[];
}

export const INCOME_AMOUNT_KEYS = ['grossActual', 'grossTarget', 'netActual', 'netTarget', 'bonusActual', 'bonusTarget', 'sideActual', 'sideTarget'] as const;
export type IncomeAmountKey = (typeof INCOME_AMOUNT_KEYS)[number];

export type IncomeYear = { readonly year: number; readonly estimated: boolean; readonly unreadable: boolean } & {
  readonly [K in IncomeAmountKey]: number | null;
};

export interface SalaryChange {
  readonly id: string;
  readonly effectiveOn: string;
  /** Null only when unreadable. */
  readonly monthlySalary: number | null;
  readonly reason: SalaryChangeReason;
  readonly note: string | null;
  /** The note could not be decrypted; `unreadable` is about the amount. */
  readonly noteUnreadable: boolean;
  readonly positionId: string | null;
  readonly estimated: boolean;
  readonly unreadable: boolean;
}

export interface Skill {
  readonly id: string;
  readonly name: string;
  readonly startedYear: number | null;
  readonly level: number;
  /** English and Simplified Chinese name for the public CV; null when none. */
  readonly translations: SkillTranslations | null;
}

export interface Certification {
  readonly id: string;
  readonly name: string;
  readonly issuer: string | null;
  readonly issuedOn: string | null;
  /** English and Simplified Chinese name and issuer for the public CV; null when none. */
  readonly translations: CertificationTranslations | null;
}

export interface JournalEntry {
  readonly id: string;
  readonly happenedOn: string;
  /** Null when the server could not decrypt it. */
  readonly content: string | null;
  readonly tags: readonly string[];
  /** False for a reference note: in the journal only, not on the timeline. */
  readonly showOnTimeline: boolean;
}

export interface IncomeAmounts {
  readonly gross: number | null;
  readonly net: number | null;
  readonly bonus: number | null;
  readonly side: number | null;
}

export interface IncomePoint {
  readonly year: number;
  readonly estimated: boolean;
  readonly unreadable: boolean;
  readonly actual: IncomeAmounts;
  readonly target: IncomeAmounts;
}

export interface SalaryStep {
  readonly id: string;
  readonly effectiveOn: string;
  /** Null only when unreadable. */
  readonly monthlySalary: number | null;
  readonly reason: SalaryChangeReason;
  readonly estimated: boolean;
  readonly unreadable: boolean;
}

/**
 * The salary in force on `today` (YYYY-MM-DD): the latest step that has taken effect, unreadable or not. A step dated
 * after today is a planned change, not the current pay. `steps` are oldest first, as the API sends them.
 */
export function currentSalaryStep(steps: readonly SalaryStep[], today: string): SalaryStep | null {
  return steps.findLast((step) => step.effectiveOn <= today) ?? null;
}

export interface CareerSummary {
  readonly incomeSeries: readonly IncomePoint[];
  readonly salarySteps: readonly SalaryStep[];
  readonly skillCount: number;
}

// Readers -----------------------------------------------------------------------------------------------------------

/** `{ items: [...] }` of a list route, each item read by `read`. */
export function readItems<T>(body: unknown, read: (value: unknown) => T): T[] {
  const items = record(body, 'list').items;
  if (!Array.isArray(items)) return malformed('items');
  return items.map(read);
}

/** A CV theme the web knows; anything else (a theme added on the server first) shows as paper. */
export const cvTheme = (value: unknown): CvTheme => CV_THEMES.find((theme) => theme === value) ?? 'paper';

export function readProfile(value: unknown): Profile {
  const o = record(value, 'profile');
  return {
    slug: str(o, 'slug'),
    displayName: strOrNull(o, 'displayName'),
    headline: strOrNull(o, 'headline'),
    bio: strOrNull(o, 'bio'),
    headlineTranslations: readTranslations(o.headlineTranslations),
    bioTranslations: readTranslations(o.bioTranslations),
    cvPublic: bool(o, 'cvPublic'),
    cvTheme: cvTheme(o.cvTheme),
    cvIndexable: bool(o, 'cvIndexable'),
    showBio: bool(o, 'showBio'),
    showPositions: bool(o, 'showPositions'),
    showAchievements: bool(o, 'showAchievements'),
    showSkills: bool(o, 'showSkills'),
    showCertifications: bool(o, 'showCertifications'),
    showArt: bool(o, 'showArt'),
  };
}

function readCvText(value: unknown): CvText | null {
  if (value === null || value === undefined) return null;
  const o = record(value, 'cv text');
  return { title: str(o, 'title'), description: strOrNull(o, 'description'), translations: readFieldTranslations(o.translations, POSITION_TRANSLATED_FIELDS) };
}

export function readAchievement(value: unknown): Achievement {
  const o = record(value, 'achievement');
  return {
    id: str(o, 'id'),
    positionId: str(o, 'positionId'),
    kind: oneOf(o, 'kind', ACHIEVEMENT_KINDS),
    title: str(o, 'title'),
    description: strOrNull(o, 'description'),
    achievedOn: strOrNull(o, 'achievedOn'),
    translations: readFieldTranslations(o.translations, ACHIEVEMENT_TRANSLATED_FIELDS),
    cvShown: bool(o, 'cvShown'),
    cvText: readCvText(o.cvText),
  };
}

export function readPosition(value: unknown): Position {
  const o = record(value, 'position');
  const achievements = o.achievements;
  return {
    id: str(o, 'id'),
    company: str(o, 'company'),
    title: str(o, 'title'),
    startDate: str(o, 'startDate'),
    endDate: strOrNull(o, 'endDate'),
    description: strOrNull(o, 'description'),
    industry: strOrNull(o, 'industry'),
    leaveReason: strOrNull(o, 'leaveReason'),
    estimated: bool(o, 'estimated'),
    translations: readFieldTranslations(o.translations, POSITION_TRANSLATED_FIELDS),
    cvShown: bool(o, 'cvShown'),
    cvText: readCvText(o.cvText),
    achievements: Array.isArray(achievements) ? achievements.map(readAchievement) : [],
  };
}

export function readIncomeYear(value: unknown): IncomeYear {
  const o = record(value, 'income year');
  return {
    year: int(o, 'year'),
    estimated: bool(o, 'estimated'),
    unreadable: bool(o, 'unreadable'),
    grossActual: intOrNull(o, 'grossActual'),
    grossTarget: intOrNull(o, 'grossTarget'),
    netActual: intOrNull(o, 'netActual'),
    netTarget: intOrNull(o, 'netTarget'),
    bonusActual: intOrNull(o, 'bonusActual'),
    bonusTarget: intOrNull(o, 'bonusTarget'),
    sideActual: intOrNull(o, 'sideActual'),
    sideTarget: intOrNull(o, 'sideTarget'),
  };
}

export function readSalaryChange(value: unknown): SalaryChange {
  const o = record(value, 'salary change');
  return {
    id: str(o, 'id'),
    effectiveOn: str(o, 'effectiveOn'),
    monthlySalary: intOrNull(o, 'monthlySalary'),
    reason: oneOf(o, 'reason', SALARY_CHANGE_REASONS),
    note: strOrNull(o, 'note'),
    noteUnreadable: bool(o, 'noteUnreadable'),
    positionId: strOrNull(o, 'positionId'),
    estimated: bool(o, 'estimated'),
    unreadable: bool(o, 'unreadable'),
  };
}

export function readSkill(value: unknown): Skill {
  const o = record(value, 'skill');
  return {
    id: str(o, 'id'),
    name: str(o, 'name'),
    startedYear: intOrNull(o, 'startedYear'),
    level: int(o, 'level'),
    translations: readFieldTranslations(o.translations, SKILL_TRANSLATED_FIELDS),
  };
}

export function readCertification(value: unknown): Certification {
  const o = record(value, 'certification');
  return {
    id: str(o, 'id'),
    name: str(o, 'name'),
    issuer: strOrNull(o, 'issuer'),
    issuedOn: strOrNull(o, 'issuedOn'),
    translations: readFieldTranslations(o.translations, CERTIFICATION_TRANSLATED_FIELDS),
  };
}

export function readJournalEntry(value: unknown): JournalEntry {
  const o = record(value, 'journal entry');
  const tags = o.tags;
  return {
    id: str(o, 'id'),
    happenedOn: str(o, 'happenedOn'),
    content: strOrNull(o, 'content'),
    tags: Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string') : [],
    showOnTimeline: bool(o, 'showOnTimeline'),
  };
}

function readAmounts(value: unknown): IncomeAmounts {
  const o = record(value, 'amounts');
  return { gross: intOrNull(o, 'gross'), net: intOrNull(o, 'net'), bonus: intOrNull(o, 'bonus'), side: intOrNull(o, 'side') };
}

export function readSummary(value: unknown): CareerSummary {
  const o = record(value, 'summary');
  const series = o.incomeSeries;
  const steps = o.salarySteps;
  if (!Array.isArray(series) || !Array.isArray(steps)) return malformed('summary');
  return {
    incomeSeries: series.map((item: unknown) => {
      const p = record(item, 'income point');
      return {
        year: int(p, 'year'),
        estimated: bool(p, 'estimated'),
        unreadable: bool(p, 'unreadable'),
        actual: readAmounts(p.actual),
        target: readAmounts(p.target),
      };
    }),
    salarySteps: steps.map((item: unknown) => {
      const s = record(item, 'salary step');
      return {
        id: str(s, 'id'),
        effectiveOn: str(s, 'effectiveOn'),
        monthlySalary: intOrNull(s, 'monthlySalary'),
        reason: oneOf(s, 'reason', SALARY_CHANGE_REASONS),
        estimated: bool(s, 'estimated'),
        unreadable: bool(s, 'unreadable'),
      };
    }),
    skillCount: intOrNull(o, 'skillCount') ?? 0,
  };
}
