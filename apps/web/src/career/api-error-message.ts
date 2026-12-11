/**
 * A failed API call as a sentence for the person: rate limit (429), the per-kind record cap (409 `too-many-records`),
 * a taken or reserved slug, a field the server refused (400 `invalid-input` with `field`), a lost session, a network
 * failure. Never a raw error code.
 */
import { ApiError } from '../api';
import type { MessageKey, Translate } from '../i18n';

const CODE_MESSAGES: Readonly<Record<string, MessageKey>> = {
  'too-many-records': 'error.tooMany',
  'slug-taken': 'error.slugTaken',
  'slug-reserved': 'error.slugReserved',
  'position-not-found': 'error.positionNotFound',
  'not-found': 'error.notFound',
  'sign-in-required': 'error.signIn',
  'payload-too-large': 'error.tooLarge',
  'year-exists': 'income.yearExists',
  'cv-not-approved': 'cvReview.error.notApproved',
  'cv-changed': 'cvReview.error.changed',
  'cv-blocked': 'cvReview.error.blocked',
  'cv-unconfirmed': 'cvReview.error.unconfirmed',
  'work-item-not-done': 'work.error.notDone',
  'work-item-no-position': 'work.error.noPosition',
  'work-item-promoted': 'work.error.promoted',
  'work-item-not-found': 'work.error.itemNotFound',
  malformed: 'error.malformed',
};

/** The full path of the request field a 400 `invalid-input` names ("bioTranslations.en"), if any. */
export function invalidFieldPath(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 400) return null;
  const field = error.extra.field;
  return typeof field === 'string' && field !== '' ? field : null;
}

/**
 * The request field a 400 `invalid-input` names, if any. A path into a list or object ("tags.0") is its top field
 * ("tags"), the one a form has a control for.
 */
export function invalidField(error: unknown): string | null {
  const top = invalidFieldPath(error)?.split('.')[0] ?? '';
  return top === '' ? null : top;
}

export function errorMessage(error: unknown, t: Translate): string {
  if (!(error instanceof ApiError)) return t('error.network');
  if (error.status === 429) return t('error.rateLimited');
  const key = CODE_MESSAGES[error.code];
  if (key === 'error.tooMany') {
    const limit = error.extra.limit;
    return t(key, { limit: typeof limit === 'number' ? limit : '' });
  }
  if (key) return t(key);
  if (error.status === 401) return t('error.signIn');
  if (error.status === 400) return t('error.invalidInput');
  return t('error.generic');
}
