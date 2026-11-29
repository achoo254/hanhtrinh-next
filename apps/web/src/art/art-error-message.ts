/** A refused picture request or portrait upload as a sentence for the person; other failures as the app's usual ones. */
import { ApiError } from '../api';
import { errorMessage } from '../career/api-error-message';
import { formatDate } from '../career/format-date';
import type { Locale, Translate } from '../i18n';

/** The Vietnamese calendar date of an instant (the quota resets at midnight in Vietnam, the day before in UTC). */
export function saigonDate(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return instant;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function artErrorMessage(error: unknown, t: Translate, locale: Locale): string {
  if (!(error instanceof ApiError)) return errorMessage(error, t);
  switch (error.code) {
    case 'portrait-required':
      return t('art.needPortrait');
    case 'art-job-pending':
      return t('art.alreadyQueued');
    case 'clip-needs-image':
      return t('art.clipNeedsImage');
    case 'art-quota': {
      const resetAt = typeof error.extra.resetAt === 'string' ? error.extra.resetAt : '';
      return t('art.quotaFull', { date: resetAt ? formatDate(saigonDate(resetAt), locale) : '' });
    }
    case 'unsupported-media':
      return t('art.portrait.wrongType');
    case 'payload-too-large':
      return t('art.portrait.tooLarge');
    default:
      return errorMessage(error, t);
  }
}
