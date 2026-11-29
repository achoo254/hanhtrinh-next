/**
 * Translations of the headline and bio for the public CV, as the API sends them (`{"en"?, "zh-CN"?}` or null). The
 * original texts are Vietnamese; a page in another language shows its translation, or the original when there is none.
 */
import type { Locale } from '../i18n';

/** The languages a profile text can be translated into, besides the original (vi). */
export const TRANSLATION_LOCALES = ['en', 'zh-CN'] as const satisfies readonly Locale[];
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];
export type Translations = { readonly [L in TranslationLocale]?: string };

/** The translations of `value`, read leniently: only the known languages with text; null when none (or not an object). */
export function readTranslations(value: unknown): Translations | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const read: { [L in TranslationLocale]?: string } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const text: unknown = Object.getOwnPropertyDescriptor(value, locale)?.value;
    if (typeof text === 'string' && text.trim() !== '') read[locale] = text;
  }
  return Object.keys(read).length > 0 ? read : null;
}

/** The text to show in `locale`: its translation when there is one, else the original. */
export function localized(original: string | null | undefined, translations: Translations | null | undefined, locale: Locale): string | null {
  const translated = locale === 'vi' ? undefined : translations?.[locale];
  return translated ?? original ?? null;
}
