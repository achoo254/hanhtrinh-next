/**
 * Translations for the public CV, as the API sends them: a profile text's `{"en"?, "zh-CN"?}`, a record's
 * `{"en"?: {field?}, "zh-CN"?: {field?}}`, or null. The original texts are Vietnamese; a page in another language shows
 * its translation, or the original when there is none.
 */
import type { Locale } from '../i18n';

/** The languages a text can be translated into, besides the original (vi). */
export const TRANSLATION_LOCALES = ['en', 'zh-CN'] as const satisfies readonly Locale[];
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];
export type Translations = { readonly [L in TranslationLocale]?: string };

/** A record's shown texts per language, each optional. */
export type FieldTranslations<F extends string> = { readonly [L in TranslationLocale]?: { readonly [K in F]?: string } };

/** The texts of each kind of record that can be translated (same lists as the server). */
export const POSITION_TRANSLATED_FIELDS = ['title', 'description'] as const;
export const ACHIEVEMENT_TRANSLATED_FIELDS = ['title', 'description'] as const;
export const CERTIFICATION_TRANSLATED_FIELDS = ['name', 'issuer'] as const;
export const SKILL_TRANSLATED_FIELDS = ['name'] as const;
export type PositionTranslations = FieldTranslations<(typeof POSITION_TRANSLATED_FIELDS)[number]>;
export type AchievementTranslations = FieldTranslations<(typeof ACHIEVEMENT_TRANSLATED_FIELDS)[number]>;
export type CertificationTranslations = FieldTranslations<(typeof CERTIFICATION_TRANSLATED_FIELDS)[number]>;
export type SkillTranslations = FieldTranslations<(typeof SKILL_TRANSLATED_FIELDS)[number]>;

/** The non-blank strings of `value` under `keys`; null when there is none (or `value` is not an object). */
function readKnownTexts<K extends string>(value: unknown, keys: readonly K[]): { readonly [k in K]?: string } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const read: { [k in K]?: string } = {};
  for (const key of keys) {
    const text: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
    if (typeof text === 'string' && text.trim() !== '') read[key] = text;
  }
  return Object.keys(read).length > 0 ? read : null;
}

/** The translations of `value`, read leniently: only the known languages with text; null when none (or not an object). */
export function readTranslations(value: unknown): Translations | null {
  return readKnownTexts(value, TRANSLATION_LOCALES);
}

/** A record's translations, read leniently: only the known languages, and in each only `fields` with text. */
export function readFieldTranslations<F extends string>(value: unknown, fields: readonly F[]): FieldTranslations<F> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const read: { [L in TranslationLocale]?: { readonly [K in F]?: string } } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const texts = readKnownTexts(Object.getOwnPropertyDescriptor(value, locale)?.value, fields);
    if (texts) read[locale] = texts;
  }
  return Object.keys(read).length > 0 ? read : null;
}

/** The text to show in `locale`: its translation when there is one, else the original. */
export function localized(original: string | null | undefined, translations: Translations | null | undefined, locale: Locale): string | null {
  const translated = locale === 'vi' ? undefined : translations?.[locale];
  return translated ?? original ?? null;
}

/** A record's `field` to show in `locale`: its translation when there is one, else the original. */
export function localizedField<F extends string, T extends string | null>(original: T, translations: FieldTranslations<F> | null | undefined, field: F, locale: Locale): T | string {
  const translated = locale === 'vi' ? undefined : translations?.[locale]?.[field];
  return translated ?? original;
}
