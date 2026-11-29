/**
 * Translations for the public CV of a profile text (headline, bio) and of a record's shown texts (jobs, projects and
 * achievements, certifications, skills): the original stays in its own column (taken as Vietnamese); a jsonb column
 * holds the other languages of the shell, each optional. Shared by the owner-scoped repositories and the public CV,
 * which may import only this package.
 */

/** The languages a profile text can be translated into, besides the original (vi). */
export const TRANSLATION_LOCALES = ['en', 'zh-CN'] as const;
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];
export type Translations = { readonly [L in TranslationLocale]?: string };

/**
 * A stored translations value read defensively: only the known languages with a non-blank string survive, so an odd
 * value never reaches a reader (least of all the public CV). Null when nothing is left.
 */
export function readTranslations(value: unknown): Translations | null {
  return readKnownTexts(value, TRANSLATION_LOCALES);
}

/**
 * Translations of a record's shown texts (a job's title and description, a certification's name and issuer), for the
 * public CV: per language, per field, each optional. `{"en"?: {title?, description?}, "zh-CN"?: {…}}`.
 */
export type FieldTranslations<F extends string> = { readonly [L in TranslationLocale]?: { readonly [K in F]?: string } };

/** The texts of each kind of record that can be translated; the column `translations` of its table holds them. */
export const POSITION_TRANSLATED_FIELDS = ['title', 'description'] as const;
export const ACHIEVEMENT_TRANSLATED_FIELDS = ['title', 'description'] as const;
export const CERTIFICATION_TRANSLATED_FIELDS = ['name', 'issuer'] as const;
export const SKILL_TRANSLATED_FIELDS = ['name'] as const;
export type PositionTranslations = FieldTranslations<(typeof POSITION_TRANSLATED_FIELDS)[number]>;
export type AchievementTranslations = FieldTranslations<(typeof ACHIEVEMENT_TRANSLATED_FIELDS)[number]>;
export type CertificationTranslations = FieldTranslations<(typeof CERTIFICATION_TRANSLATED_FIELDS)[number]>;
export type SkillTranslations = FieldTranslations<(typeof SKILL_TRANSLATED_FIELDS)[number]>;

/**
 * A stored record translations value read defensively: only the known languages, and in each only `fields` with a
 * non-blank string, survive (a language left empty goes). Null when nothing is left.
 */
export function readFieldTranslations<F extends string>(value: unknown, fields: readonly F[]): FieldTranslations<F> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const read: { [L in TranslationLocale]?: { readonly [K in F]?: string } } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const texts = readKnownTexts(Object.getOwnPropertyDescriptor(value, locale)?.value, fields);
    if (texts) read[locale] = texts;
  }
  return Object.keys(read).length > 0 ? read : null;
}

/** The non-blank strings of `value` under the keys `keys`; null when there is none (or `value` is not an object). */
function readKnownTexts<K extends string>(value: unknown, keys: readonly K[]): { readonly [k in K]?: string } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const read: { [k in K]?: string } = {};
  for (const key of keys) {
    const text: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
    if (typeof text === 'string' && text.trim() !== '') read[key] = text;
  }
  return Object.keys(read).length > 0 ? read : null;
}
