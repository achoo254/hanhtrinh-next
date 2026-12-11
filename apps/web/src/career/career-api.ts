/**
 * The career API (see the README's "API sự nghiệp"), one function per call. Bodies are the zod schemas of
 * apps/server/src/career/schemas.ts: on create the required fields, on change only the fields that changed (`null`
 * clears an optional one). Answers are read by career-types.ts.
 */
import { call, jsonInit } from '../api';
import {
  readAchievement,
  readCertification,
  readIncomeYear,
  readItems,
  readJournalEntry,
  readPosition,
  readProfile,
  readSalaryChange,
  readSkill,
  readSummary,
  type Achievement,
  type AchievementKind,
  type CareerSummary,
  type CvText,
  type CvTheme,
  type Certification,
  type IncomeAmountKey,
  type IncomeYear,
  type JournalEntry,
  type Position,
  type Profile,
  type SalaryChange,
  type SalaryChangeReason,
  type Skill,
} from './career-types';
import { readPublicCv, type PublicCv } from './public-cv-types';
import type { TranslationLocale } from './translations';

export type TranslationsInput = { readonly [L in TranslationLocale]?: string | null };
/** A record's translations to save, per language and field: text sets a field, null removes it, a field left out stays. */
export type FieldTranslationsInput<F extends string> = { readonly [L in TranslationLocale]?: { readonly [K in F]?: string | null } | null };

export interface ProfileInput {
  readonly slug?: string;
  readonly displayName?: string | null;
  readonly headline?: string | null;
  readonly bio?: string | null;
  /** Per language: text sets it, null removes it, a language left out stays. */
  readonly headlineTranslations?: TranslationsInput | null;
  readonly bioTranslations?: TranslationsInput | null;
  readonly cvPublic?: boolean;
  readonly cvTheme?: CvTheme;
  readonly cvIndexable?: boolean;
  readonly showBio?: boolean;
  readonly showPositions?: boolean;
  readonly showAchievements?: boolean;
  readonly showSkills?: boolean;
  readonly showCertifications?: boolean;
  readonly showArt?: boolean;
}

export interface PositionInput {
  readonly company?: string;
  readonly title?: string;
  readonly startDate?: string;
  readonly endDate?: string | null;
  readonly description?: string | null;
  readonly industry?: string | null;
  readonly leaveReason?: string | null;
  readonly estimated?: boolean;
  readonly translations?: FieldTranslationsInput<'title' | 'description'> | null;
  readonly cvShown?: boolean;
  /** Replaced as a whole; null removes it. */
  readonly cvText?: CvText | null;
}

export interface AchievementInput {
  readonly kind?: AchievementKind;
  readonly title?: string;
  readonly description?: string | null;
  readonly achievedOn?: string | null;
  readonly translations?: FieldTranslationsInput<'title' | 'description'> | null;
  readonly cvShown?: boolean;
  /** Replaced as a whole; null removes it. */
  readonly cvText?: CvText | null;
}

export type IncomeYearInput = { readonly estimated?: boolean } & { readonly [K in IncomeAmountKey]?: number | null };

export interface SalaryChangeInput {
  readonly effectiveOn?: string;
  readonly monthlySalary?: number;
  readonly reason?: SalaryChangeReason;
  readonly note?: string | null;
  readonly positionId?: string | null;
  readonly estimated?: boolean;
}

export interface SkillInput {
  readonly name?: string;
  readonly startedYear?: number | null;
  readonly level?: number;
  readonly translations?: FieldTranslationsInput<'name'> | null;
}

export interface CertificationInput {
  readonly name?: string;
  readonly issuer?: string | null;
  readonly issuedOn?: string | null;
  readonly translations?: FieldTranslationsInput<'name' | 'issuer'> | null;
}

export interface JournalInput {
  readonly happenedOn?: string;
  readonly content?: string;
  readonly tags?: readonly string[];
  readonly showOnTimeline?: boolean;
}

/** List, create, change and delete of a collection addressed by id. */
export interface Collection<T, Input> {
  list(): Promise<T[]>;
  create(input: Input): Promise<T>;
  update(id: string, patch: Input): Promise<T>;
  remove(id: string): Promise<void>;
}

export function collection<T, Input>(path: string, read: (value: unknown) => T): Collection<T, Input> {
  return {
    list: async () => readItems(await call(path), read),
    create: async (input) => read(await call(path, jsonInit('POST', input))),
    update: async (id, patch) => read(await call(`${path}/${encodeURIComponent(id)}`, jsonInit('PATCH', patch))),
    remove: async (id) => {
      await call(`${path}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  };
}

export const positionsApi = collection<Position, PositionInput>('/api/positions', readPosition);
export const salaryChangesApi = collection<SalaryChange, SalaryChangeInput>('/api/salary-changes', readSalaryChange);
export const skillsApi = collection<Skill, SkillInput>('/api/skills', readSkill);
export const certificationsApi = collection<Certification, CertificationInput>('/api/certifications', readCertification);
export const journalApi = collection<JournalEntry, JournalInput>('/api/journal', readJournalEntry);

/** The achievements of one position. */
export const achievementsApi = (positionId: string): Collection<Achievement, AchievementInput> =>
  collection(`/api/positions/${encodeURIComponent(positionId)}/achievements`, readAchievement);

export const getProfile = async (): Promise<Profile> => readProfile(await call('/api/profile'));
export const updateProfile = async (patch: ProfileInput): Promise<Profile> => readProfile(await call('/api/profile', jsonInit('PUT', patch)));

export const listIncomeYears = async (): Promise<IncomeYear[]> => readItems(await call('/api/income-years'), readIncomeYear);
/** Changes the year (or creates it): omitted amounts keep their value, `null` clears one. */
export const putIncomeYear = async (year: number, input: IncomeYearInput): Promise<IncomeYear> =>
  readIncomeYear(await call(`/api/income-years/${year}`, jsonInit('PUT', input)));
/** Adds a new year only: an ApiError 409 `year-exists` when the year is already recorded, nothing merged into it. */
export const createIncomeYear = async (year: number, input: IncomeYearInput): Promise<IncomeYear> =>
  readIncomeYear(await call(`/api/income-years/${year}?create=1`, jsonInit('PUT', input)));
export const removeIncomeYear = async (year: number): Promise<void> => {
  await call(`/api/income-years/${year}`, { method: 'DELETE' });
};

export const getSummary = async (): Promise<CareerSummary> => readSummary(await call('/api/summary'));

/** The public CV of a slug, signed in or not: an ApiError 404 `not-found` when no CV is public there. */
export const getPublicCv = async (slug: string): Promise<PublicCv> => readPublicCv(await call(`/api/public/${encodeURIComponent(slug)}`));
