/**
 * Translations of a profile text (headline, bio) for the public CV: the original stays in its own column (taken as
 * Vietnamese); the jsonb column holds the other languages of the shell, each optional. Shared by the owner-scoped
 * profile repository and the public CV, which may import only this package.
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
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const read: { [L in TranslationLocale]?: string } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const text: unknown = Object.getOwnPropertyDescriptor(value, locale)?.value;
    if (typeof text === 'string' && text.trim() !== '') read[locale] = text;
  }
  return Object.keys(read).length > 0 ? read : null;
}
