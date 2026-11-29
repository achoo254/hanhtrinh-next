/**
 * The folded "Translations (English, 中文)" group of a record form: for each translated field, one box per language.
 * It starts open only when the record already has a translation (or the server refused one of its boxes), so the main
 * form stays short. A blank box saves as null: the public CV then shows the Vietnamese original. Each box is named as
 * the API names it ("translations.en.title"), so a server refusal lands under it. Only the boxes the person changed are
 * sent: the server keeps every field left out, so a translation the owner's AI wrote meanwhile (over MCP) survives a
 * save that never touched it.
 */
import { useCallback, useState, type ReactNode } from 'react';
import type { FieldTranslationsInput } from '../career/career-api';
import { TRANSLATION_LOCALES, type FieldTranslations, type TranslationLocale } from '../career/translations';
import { useI18n } from '../i18n';
import { TextAreaField, TextField } from './form-fields';
import { textOrNull, type FieldErrors } from './use-form-submit';

/** Each language by its own name, the same in every interface language. */
const LANGUAGE_NAMES: Readonly<Record<TranslationLocale, string>> = { en: 'English', 'zh-CN': '中文' };

export interface TranslatedField<F extends string> {
  readonly field: F;
  /** The label of the original field ("Chức danh"); the language is added to it. */
  readonly label: string;
  readonly maxLength: number;
  readonly multiline?: boolean;
}

/** The boxes' text, per language and field. */
export type TranslationDraft<F extends string> = { readonly [L in TranslationLocale]: { readonly [K in F]?: string } };

/** The API names of the boxes ("translations.en.title"), for useFormSubmit. */
export const translationFieldNames = (fields: readonly string[]): string[] => TRANSLATION_LOCALES.flatMap((locale) => fields.map((field) => `translations.${locale}.${field}`));

export interface TranslationDraftState<F extends string> {
  readonly draft: TranslationDraft<F>;
  setText(locale: TranslationLocale, field: F, value: string): void;
  /** The boxes changed since the form opened, blank as null, for the request body (the rest stay as stored). */
  input(): FieldTranslationsInput<F>;
}

export function useTranslationDraft<F extends string>(fields: readonly F[], stored: FieldTranslations<F> | null): TranslationDraftState<F> {
  const [draft, setDraft] = useState<TranslationDraft<F>>(() => ({ en: { ...stored?.en }, 'zh-CN': { ...stored?.['zh-CN'] } }));
  const setText = useCallback((locale: TranslationLocale, field: F, value: string) => setDraft((current) => ({ ...current, [locale]: { ...current[locale], [field]: value } })), []);
  const input = (): FieldTranslationsInput<F> => {
    const textsOf = (locale: TranslationLocale): { [K in F]?: string | null } => {
      const texts: { [K in F]?: string | null } = {};
      for (const field of fields) {
        const text = textOrNull(draft[locale][field] ?? '');
        if (text !== textOrNull(stored?.[locale]?.[field] ?? '')) texts[field] = text;
      }
      return texts;
    };
    const input: { [L in TranslationLocale]?: { [K in F]?: string | null } } = {};
    for (const locale of TRANSLATION_LOCALES) {
      const texts = textsOf(locale);
      if (Object.keys(texts).length > 0) input[locale] = texts;
    }
    return input;
  };
  return { draft, setText, input };
}

export function TranslationFields<F extends string>({
  form,
  fields,
  state,
  errors,
}: {
  readonly form: string;
  readonly fields: readonly TranslatedField<F>[];
  readonly state: TranslationDraftState<F>;
  readonly errors: FieldErrors;
}): ReactNode {
  const { t } = useI18n();
  const { draft, setText } = state;
  const [open, setOpen] = useState(() => TRANSLATION_LOCALES.some((locale) => fields.some(({ field }) => (draft[locale][field] ?? '').trim() !== '')));
  const refused = Object.keys(errors).some((name) => name.startsWith('translations.'));
  const box = (locale: TranslationLocale, { field, label, maxLength, multiline }: TranslatedField<F>): ReactNode => {
    const props = {
      form,
      name: `translations.${locale}.${field}`,
      label: `${label} (${LANGUAGE_NAMES[locale]})`,
      value: draft[locale][field] ?? '',
      onChange: (value: string) => setText(locale, field, value),
      maxLength,
      error: errors[`translations.${locale}.${field}`],
    };
    return multiline ? <TextAreaField key={props.name} {...props} rows={2} /> : <TextField key={props.name} {...props} />;
  };
  const single = fields.filter((f) => !f.multiline);
  const multi = fields.filter((f) => f.multiline);
  return (
    <details className="translation-fields" data-id={`${form}-translations`} open={open || refused} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="translation-fields-summary" data-id={`${form}-translations-toggle`}>
        {t('translations.group')}
      </summary>
      <div className="translation-fields-body">
        <p className="field-hint">{t('translations.groupHint')}</p>
        {single.length > 0 ? <div className="form-grid">{single.flatMap((f) => TRANSLATION_LOCALES.map((locale) => box(locale, f)))}</div> : null}
        {multi.flatMap((f) => TRANSLATION_LOCALES.map((locale) => box(locale, f)))}
      </div>
    </details>
  );
}
