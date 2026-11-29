/**
 * The career data as the API sends it (apps/server/src/career), read defensively: a body that does not have the
 * expected shape is an ApiError `malformed` rather than a crash deep inside a component. Money amounts are whole VND;
 * an amount the server could not decrypt comes back null with `unreadable: true` on its item.
 */
import { ApiError } from '../api';
import { readTranslations, type Translations } from './translations';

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

export interface Achievement {
  readonly id: string;
  readonly positionId: string;
  readonly kind: AchievementKind;
  readonly title: string;
  readonly description: string | null;
  readonly achievedOn: string | null;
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
  readonly positionId: string | null;
  readonly estimated: boolean;
  readonly unreadable: boolean;
}

export interface Skill {
  readonly id: string;
  readonly name: string;
  readonly startedYear: number | null;
  readonly level: number;
}

export interface Certification {
  readonly id: string;
  readonly name: string;
  readonly issuer: string | null;
  readonly issuedOn: string | null;
}

export interface JournalEntry {
  readonly id: string;
  readonly happenedOn: string;
  readonly content: string;
  readonly tags: readonly string[];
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

type Rec = Readonly<Record<string, unknown>>;

function malformed(what: string): never {
  throw new ApiError(0, 'malformed', { what });
}

function record(value: unknown, what: string): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return malformed(what);
  // Checked just above: a non-null, non-array object, read only through the typed readers below.
  return value as Rec;
}

function str(o: Rec, key: string): string {
  const value = o[key];
  return typeof value === 'string' ? value : malformed(key);
}

function strOrNull(o: Rec, key: string): string | null {
  const value = o[key];
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : malformed(key);
}

function int(o: Rec, key: string): number {
  const value = o[key];
  return typeof value === 'number' && Number.isInteger(value) ? value : malformed(key);
}

function intOrNull(o: Rec, key: string): number | null {
  const value = o[key];
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isInteger(value) ? value : malformed(key);
}

const bool = (o: Rec, key: string): boolean => o[key] === true;

function oneOf<T extends string>(o: Rec, key: string, allowed: readonly T[]): T {
  const value = o[key];
  const match = allowed.find((option) => option === value);
  return match ?? malformed(key);
}

/** `{ items: [...] }` of a list route, each item read by `read`. */
export function readItems<T>(body: unknown, read: (value: unknown) => T): T[] {
  const items = record(body, 'list').items;
  if (!Array.isArray(items)) return malformed('items');
  return items.map(read);
}

/** A CV theme the web knows; anything else (a theme added on the server first) shows as paper. */
const cvTheme = (value: unknown): CvTheme => CV_THEMES.find((theme) => theme === value) ?? 'paper';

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

export function readAchievement(value: unknown): Achievement {
  const o = record(value, 'achievement');
  return {
    id: str(o, 'id'),
    positionId: str(o, 'positionId'),
    kind: oneOf(o, 'kind', ACHIEVEMENT_KINDS),
    title: str(o, 'title'),
    description: strOrNull(o, 'description'),
    achievedOn: strOrNull(o, 'achievedOn'),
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
    positionId: strOrNull(o, 'positionId'),
    estimated: bool(o, 'estimated'),
    unreadable: bool(o, 'unreadable'),
  };
}

export function readSkill(value: unknown): Skill {
  const o = record(value, 'skill');
  return { id: str(o, 'id'), name: str(o, 'name'), startedYear: intOrNull(o, 'startedYear'), level: int(o, 'level') };
}

export function readCertification(value: unknown): Certification {
  const o = record(value, 'certification');
  return { id: str(o, 'id'), name: str(o, 'name'), issuer: strOrNull(o, 'issuer'), issuedOn: strOrNull(o, 'issuedOn') };
}

export function readJournalEntry(value: unknown): JournalEntry {
  const o = record(value, 'journal entry');
  const tags = o.tags;
  return {
    id: str(o, 'id'),
    happenedOn: str(o, 'happenedOn'),
    content: str(o, 'content'),
    tags: Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string') : [],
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

// Public CV ---------------------------------------------------------------------------------------------------------

/**
 * The public CV of `GET /api/public/:slug` (apps/server/src/public/public-cv.ts). A section is undefined when its
 * owner left it off, so the page shows nothing for it; there is never an amount, goal or journal line in it.
 */
export interface PublicAchievement {
  readonly kind: string;
  readonly title: string;
  readonly description: string | null;
  readonly achievedOn: string | null;
}

export interface PublicPosition {
  readonly title: string;
  readonly company: string;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly description: string | null;
  readonly achievements?: readonly PublicAchievement[];
  /** A same-origin `/api/public/...` picture URL, only when drawn and shown. */
  readonly pictureUrl?: string;
}

export interface PublicCv {
  readonly slug: string;
  readonly displayName: string | null;
  readonly theme: CvTheme;
  readonly indexable: boolean;
  readonly headline?: string | null;
  readonly bio?: string | null;
  /** Sent with headline and bio; the page picks the viewer's language (see translations.ts). */
  readonly headlineTranslations?: Translations | null;
  readonly bioTranslations?: Translations | null;
  readonly positions?: readonly PublicPosition[];
  readonly skills?: readonly { readonly name: string; readonly level: number }[];
  readonly certifications?: readonly { readonly name: string; readonly issuer: string | null; readonly issuedOn: string | null }[];
  /** The newest drawn picture of the shown jobs (same-origin), for the page's hero. */
  readonly heroUrl?: string;
}

/** `key` read by `read` when the body has it; omitted otherwise. */
function optionalList<T>(o: Rec, key: string, read: (value: unknown) => T): readonly T[] | undefined {
  const value = o[key];
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value.map(read) : malformed(key);
}

function readPublicPosition(value: unknown): PublicPosition {
  const o = record(value, 'public position');
  const achievements = optionalList(o, 'achievements', (item): PublicAchievement => {
    const a = record(item, 'public achievement');
    return { kind: str(a, 'kind'), title: str(a, 'title'), description: strOrNull(a, 'description'), achievedOn: strOrNull(a, 'achievedOn') };
  });
  const picture = strOrNull(o, 'pictureUrl');
  return {
    title: str(o, 'title'),
    company: str(o, 'company'),
    startDate: str(o, 'startDate'),
    endDate: strOrNull(o, 'endDate'),
    description: strOrNull(o, 'description'),
    ...(achievements ? { achievements } : {}),
    // Only a picture this site serves for the CV is shown: never a link to somewhere else.
    ...(picture?.startsWith('/api/public/') ? { pictureUrl: picture } : {}),
  };
}

export function readPublicCv(value: unknown): PublicCv {
  const o = record(value, 'public cv');
  const positions = optionalList(o, 'positions', readPublicPosition);
  const skills = optionalList(o, 'skills', (item) => {
    const s = record(item, 'public skill');
    return { name: str(s, 'name'), level: int(s, 'level') };
  });
  const certifications = optionalList(o, 'certifications', (item) => {
    const c = record(item, 'public certification');
    return { name: str(c, 'name'), issuer: strOrNull(c, 'issuer'), issuedOn: strOrNull(c, 'issuedOn') };
  });
  return {
    slug: str(o, 'slug'),
    displayName: strOrNull(o, 'displayName'),
    theme: cvTheme(o.theme),
    indexable: bool(o, 'indexable'),
    ...('headline' in o ? { headline: strOrNull(o, 'headline') } : {}),
    ...('bio' in o ? { bio: strOrNull(o, 'bio') } : {}),
    ...('headlineTranslations' in o ? { headlineTranslations: readTranslations(o.headlineTranslations) } : {}),
    ...('bioTranslations' in o ? { bioTranslations: readTranslations(o.bioTranslations) } : {}),
    ...(positions ? { positions } : {}),
    ...(skills ? { skills } : {}),
    ...(certifications ? { certifications } : {}),
    ...(typeof o.heroUrl === 'string' && o.heroUrl.startsWith('/') ? { heroUrl: o.heroUrl } : {}),
  };
}
