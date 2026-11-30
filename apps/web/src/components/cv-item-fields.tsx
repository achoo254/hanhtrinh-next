/**
 * What a job's or project's form says about the public CV: whether it is picked, and the text the CV shows instead of
 * its own. Only what changed here is sent, so a draft the owner's AI wrote meanwhile (over MCP) survives a save that
 * never touched it. Boxes are named as the API names them, so a server refusal lands under its box.
 */
import { useState, type ReactNode } from 'react';
import type { CvText } from '../career/career-types';
import { TRANSLATION_LOCALES, type TranslationLocale } from '../career/translations';
import { useI18n } from '../i18n';
import { CheckboxField, TextAreaField, TextField } from './form-fields';
import { textOrNull, type FieldErrors } from './use-form-submit';

const LANGUAGES: Readonly<Record<'vi' | TranslationLocale, { readonly label: string; readonly path: string }>> = {
  vi: { label: 'Tiếng Việt', path: 'cvText' },
  en: { label: 'English', path: 'cvText.translations.en' },
  'zh-CN': { label: '中文', path: 'cvText.translations.zh-CN' },
};
const LOCALES = ['vi', ...TRANSLATION_LOCALES] as const;
type Box = `${(typeof LOCALES)[number]}.${'title' | 'description'}`;
type Boxes = { readonly [K in Box]?: string };

/** The API names of the controls, for useFormSubmit. */
export const CV_ITEM_FIELDS: readonly string[] = ['cvShown', ...LOCALES.flatMap((locale) => [`${LANGUAGES[locale].path}.title`, `${LANGUAGES[locale].path}.description`])];

function boxesOf(text: CvText | null): Boxes {
  const boxes: { [K in Box]?: string } = { 'vi.title': text?.title ?? '', 'vi.description': text?.description ?? '' };
  for (const locale of TRANSLATION_LOCALES) {
    boxes[`${locale}.title`] = text?.translations?.[locale]?.title ?? '';
    boxes[`${locale}.description`] = text?.translations?.[locale]?.description ?? '';
  }
  return boxes;
}

const isBlank = (boxes: Boxes): boolean => Object.values(boxes).every((value) => textOrNull(value) === null);

/** The CV text the boxes say; null when they are all blank. */
function textOf(boxes: Boxes): CvText | null {
  if (isBlank(boxes)) return null;
  const read = (box: Box): string | null => textOrNull(boxes[box] ?? '');
  const translations: { [L in TranslationLocale]?: { title?: string; description?: string } } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const title = read(`${locale}.title`);
    const description = read(`${locale}.description`);
    if (title !== null || description !== null) translations[locale] = { ...(title === null ? {} : { title }), ...(description === null ? {} : { description }) };
  }
  return { title: read('vi.title') ?? '', description: read('vi.description'), translations: Object.keys(translations).length > 0 ? translations : null };
}

export interface CvItemDraft {
  readonly shown: boolean;
  setShown(shown: boolean): void;
  readonly boxes: Boxes;
  setBox(box: Box, value: string): void;
  /** Some box is filled in but not the title, which the CV text needs. */
  titleMissing(): boolean;
  /** What changed since the form opened, for the request body. */
  input(): { readonly cvShown?: boolean; readonly cvText?: CvText | null };
}

export function useCvItemDraft(item: { readonly cvShown: boolean; readonly cvText: CvText | null } | null): CvItemDraft {
  const [initial] = useState(() => ({ shown: item?.cvShown ?? false, boxes: boxesOf(item?.cvText ?? null) }));
  const [shown, setShown] = useState(initial.shown);
  const [boxes, setBoxes] = useState(initial.boxes);
  return {
    shown,
    setShown,
    boxes,
    setBox: (box, value) => setBoxes((current) => ({ ...current, [box]: value })),
    titleMissing: () => !isBlank(boxes) && textOrNull(boxes['vi.title'] ?? '') === null,
    input: () => {
      const text = textOf(boxes);
      return {
        ...(shown === initial.shown ? {} : { cvShown: shown }),
        ...(JSON.stringify(text) === JSON.stringify(textOf(initial.boxes)) ? {} : { cvText: text }),
      };
    },
  };
}

export function CvItemFields({
  form,
  state,
  errors,
  titleLabel,
  descriptionLabel,
  titleMax,
}: {
  readonly form: string;
  readonly state: CvItemDraft;
  readonly errors: FieldErrors;
  readonly titleLabel: string;
  readonly descriptionLabel: string;
  readonly titleMax: number;
}): ReactNode {
  const { t } = useI18n();
  const [open, setOpen] = useState(() => !isBlank(state.boxes));
  const refused = Object.keys(errors).some((name) => name.startsWith('cvText'));
  const props = (locale: (typeof LOCALES)[number], field: 'title' | 'description', label: string) => {
    const name = `${LANGUAGES[locale].path}.${field}`;
    const box: Box = `${locale}.${field}`;
    return { form, name, label: `${label} (${LANGUAGES[locale].label})`, value: state.boxes[box] ?? '', onChange: (value: string) => state.setBox(box, value), error: errors[name] };
  };
  return (
    <>
      <CheckboxField form={form} name="cvShown" label={t('cvItem.shown')} hint={t('cvItem.shownHint')} checked={state.shown} onChange={state.setShown} />
      <details className="translation-fields" data-id={`${form}-cv-text`} open={open || refused} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="translation-fields-summary" data-id={`${form}-cv-text-toggle`}>
          {t('cvItem.text')}
        </summary>
        <div className="translation-fields-body">
          <p className="field-hint">{t('cvItem.textHint')}</p>
          <div className="form-grid">
            {LOCALES.map((locale) => (
              <TextField key={locale} {...props(locale, 'title', titleLabel)} maxLength={titleMax} />
            ))}
          </div>
          {LOCALES.map((locale) => (
            <TextAreaField key={locale} {...props(locale, 'description', descriptionLabel)} maxLength={5000} rows={2} />
          ))}
        </div>
      </details>
    </>
  );
}
