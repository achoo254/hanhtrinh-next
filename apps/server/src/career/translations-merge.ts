/**
 * How a translations patch (career/schemas.ts) lands on what is stored, for the profile texts and for the records the
 * public CV shows. Key by key: a value given is set, null removes it, a key left out stays; null as a whole removes
 * everything. What is left empty is stored as SQL null, never as an empty object.
 */
import { TRANSLATION_LOCALES, type FieldTranslations, type TranslationLocale, type Translations } from '@hanhtrinh/db';
import type { TranslationsPatch } from './schemas';

/** A record translations patch as the zod schemas parse it, per language and per field. */
export type FieldTranslationsPatch<F extends string> = {
  readonly [L in TranslationLocale]?: { readonly [K in F]?: string | null | undefined } | null | undefined;
} | null;

/** `current` with `patch` applied key by key; `apply` turns a given value into the stored one (null drops the key). */
function mergeKeys<K extends string, V, P>(
  keys: readonly K[],
  current: { readonly [k in K]?: V } | null | undefined,
  patch: { readonly [k in K]?: P | null | undefined },
  apply: (stored: V | undefined, given: P) => V | null,
): { [k in K]?: V } | null {
  const merged: { [k in K]?: V } = {};
  for (const key of keys) {
    const given = patch[key];
    const next = given === undefined ? current?.[key] : given === null ? null : apply(current?.[key], given);
    if (next !== null && next !== undefined) merged[key] = next;
  }
  return Object.keys(merged).length > 0 ? merged : null;
}

const replace = (_stored: string | undefined, given: string): string => given;

/** The translations of a profile text with `patch` applied, language by language. */
export function mergeTranslations(current: Translations | null, patch: TranslationsPatch): Translations | null {
  if (patch === null) return null;
  return mergeKeys(TRANSLATION_LOCALES, current, patch, replace);
}

/** The translations of a record with `patch` applied, language by language and, within a language, field by field. */
export function mergeFieldTranslations<F extends string>(fields: readonly F[], current: FieldTranslations<F> | null, patch: FieldTranslationsPatch<F>): FieldTranslations<F> | null {
  if (patch === null) return null;
  return mergeKeys(TRANSLATION_LOCALES, current, patch, (stored, given) => mergeKeys(fields, stored, given, replace));
}

/**
 * The `translations` column change of a record patch: nothing when the patch names no translations, else the stored
 * value (read only then) merged with it. Read then write: a record has one owner, so two edits racing on it lose at
 * most that owner's own concurrent change.
 */
export async function translationsChange<F extends string>(
  fields: readonly F[],
  patch: FieldTranslationsPatch<F> | undefined,
  stored: () => Promise<FieldTranslations<F> | null | undefined>,
): Promise<{ translations?: FieldTranslations<F> | null }> {
  if (patch === undefined) return {};
  return { translations: mergeFieldTranslations(fields, patch === null ? null : ((await stored()) ?? null), patch) };
}
