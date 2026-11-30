/**
 * The text a job, project or achievement shows on the public CV instead of its own. It replaces title, description
 * and translations as one whole, so nothing of the private, detailed text (in any language) shows next to it.
 */
import { readFieldTranslations, type FieldTranslations } from './translations';

export const CV_TEXT_FIELDS = ['title', 'description'] as const;

export interface CvText {
  readonly title: string;
  readonly description: string | null;
  readonly translations: FieldTranslations<(typeof CV_TEXT_FIELDS)[number]> | null;
}

/**
 * A stored CV text read defensively: null when there is none. A value that is present but has no title throws rather
 * than reading as "none", which would put the private text on the CV.
 */
export function readCvText(value: unknown): CvText | null {
  if (value === null || value === undefined) return null;
  const read = (key: string): string | null => {
    const text: unknown = typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
    return typeof text === 'string' && text.trim() !== '' ? text : null;
  };
  const title = read('title');
  if (title === null) throw new Error('stored CV text has no title');
  const translations: unknown = Object.getOwnPropertyDescriptor(value, 'translations')?.value;
  return { title, description: read('description'), translations: readFieldTranslations(translations, CV_TEXT_FIELDS) };
}
