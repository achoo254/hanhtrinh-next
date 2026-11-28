import type { Locale } from '../messages';

/** A YYYY-MM-DD date of the API as the locale writes it (15/03/2020, 3/15/2020, 2020/3/15). Read as UTC, so no day shift. */
export function formatDate(iso: string, locale: Locale): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' }).format(date);
}

/** Month and year only (03/2020), for job periods. */
export function formatMonth(iso: string, locale: Locale): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', timeZone: 'UTC' }).format(date);
}

/** Today in the browser's time zone, YYYY-MM-DD. */
export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The calendar year of a YYYY-MM-DD date. */
export const yearOf = (iso: string): number => Number(iso.slice(0, 4));

/** Whether a date input's value is a real date (the browser gives '' for anything else, but tests and old browsers may not). */
export const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime());
