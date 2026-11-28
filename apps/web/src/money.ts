/**
 * VND amounts as people type and read them. Amounts are whole đồng (integers ≥ 0), as the API keeps them.
 *
 * Typed forms accepted by `parseMoney`:
 *   "35000000", "35.000.000", "35,000,000"   no unit: `.` or `,` only between groups of three digits
 *   "35tr", "35 triệu", "1,2 tỷ", "0,500 tr"  with a unit word (k/nghìn, tr/triệu, tỷ): `,` is ALWAYS the decimal mark
 *   "1.500k", "1.250,5 tr"                    …and `.` separates thousands ("1.500k" = 1.500.000)
 *   "1.5tr"                                   a lone `.` not followed by three digits cannot be thousands: decimal
 *   "35.000.000 đ", "35000000 VND"            a currency mark at the end is ignored
 * So "0,500 tr" = 500.000, "1,250 tỷ" = 1.250.000.000, "2,500tr" = 2.500.000, "1.500k" = 1.500.000.
 */
import type { Locale } from './messages';

export type MoneyParse = { readonly ok: true; readonly value: number | null } | { readonly ok: false };

/** Multipliers of the unit words, longest spellings first so "triệu" is not read as "tr" + "iệu". */
const UNITS: readonly (readonly [string, number])[] = [
  ['triệu', 1e6],
  ['trieu', 1e6],
  ['nghìn', 1e3],
  ['nghin', 1e3],
  ['ngàn', 1e3],
  ['ngan', 1e3],
  ['tỷ', 1e9],
  ['tỉ', 1e9],
  ['ty', 1e9],
  ['ti', 1e9],
  ['tr', 1e6],
  ['k', 1e3],
  ['m', 1e6],
  ['b', 1e9],
];

const CURRENCY_MARKS = /(?:vnd|vnđ|đồng|dong|đ|₫)$/u;

const failed: MoneyParse = { ok: false };

/** Digits with a decimal part, `scale` being the unit (1e3, 1e6, 1e9): exact integer, or null when not whole đồng. */
function scaled(whole: string, fraction: string, scale: number): number | null {
  const fractionScale = 10 ** fraction.length;
  if (fractionScale > scale) return null;
  return Number(whole) * scale + Number(fraction || '0') * (scale / fractionScale);
}

/** Reads a typed VND amount. Blank is `{ ok: true, value: null }` (no amount); anything unreadable is `{ ok: false }`. */
export function parseMoney(input: string): MoneyParse {
  let text = input.trim().toLowerCase().normalize('NFC').replace(/\s+/g, '');
  if (text === '') return { ok: true, value: null };
  text = text.replace(CURRENCY_MARKS, '');
  let scale = 1;
  for (const [word, multiplier] of UNITS) {
    if (text.endsWith(word)) {
      scale = multiplier;
      text = text.slice(0, -word.length);
      break;
    }
  }
  let value: number | null;
  if (scale === 1) {
    // Plain amount: separators only between groups of three digits.
    if (!/^\d+$/.test(text) && !/^\d{1,3}(?:[.,]\d{3})+$/.test(text)) return failed;
    value = Number(text.replace(/[.,]/g, ''));
  } else {
    // Whole part (dots between thousands) with an optional decimal part after a comma; else one dot as decimal mark.
    const commaDecimal = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?$/.exec(text);
    const dotDecimal = /^(\d+)\.(\d+)$/.exec(text);
    if (commaDecimal) value = scaled((commaDecimal[1] ?? '').replace(/\./g, ''), commaDecimal[2] ?? '', scale);
    else if (dotDecimal) value = scaled(dotDecimal[1] ?? '', dotDecimal[2] ?? '', scale);
    else return failed;
  }
  if (value === null || !Number.isSafeInteger(value) || value < 0) return failed;
  return { ok: true, value };
}

/** "35.000.000": dots between thousands, as written in Vietnam (used in every language: the currency is VND). */
export function formatMoney(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** One decimal at most, trailing zero dropped, with the locale's decimal mark. */
function oneDecimal(value: number, mark: string): string {
  const rounded = Math.round(value * 10) / 10;
  return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)).replace('.', mark);
}

/** Units of each language for short amounts, largest first, with the decimal mark. */
const SHORT_UNITS: Readonly<Record<Locale, { readonly mark: string; readonly units: readonly (readonly [number, string])[] }>> = {
  vi: { mark: ',', units: [[1e9, ' tỷ'], [1e6, ' tr'], [1e3, 'k']] },
  en: { mark: '.', units: [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] },
  'zh-CN': { mark: '.', units: [[1e8, '亿'], [1e4, '万']] },
};

/** `value` in units of `size`, rounded to one decimal as it would be written. */
const roundedIn = (value: number, size: number): number => Math.round((value / size) * 10) / 10;

/**
 * Short amount for chart axes: "35 tr", "1,2 tỷ" / "35M", "1.2B" / "3500万", "1.2亿". A unit is used once the amount
 * reaches it, or would read as a whole one of it in the next smaller unit after rounding: 999.950.000 is "1 tỷ", not
 * "1000 tr", and 999.999 is "1 tr", not "1000k".
 */
export function formatMoneyShort(value: number, locale: Locale): string {
  const { mark, units } = SHORT_UNITS[locale];
  for (const [i, [size, suffix]] of units.entries()) {
    const smaller = units[i + 1]?.[0] ?? 1;
    if (value >= size || roundedIn(value, smaller) >= size / smaller) return `${oneDecimal(value / size, mark)}${suffix}`;
  }
  return String(value);
}
