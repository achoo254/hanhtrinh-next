/**
 * VND amounts as people type and read them. Amounts are whole đồng (integers ≥ 0), as the API keeps them.
 *
 * Typed forms accepted by `parseMoney`:
 *   "35000000", "35.000.000", "35,000,000"   plain, with or without thousand separators (groups of three)
 *   "35tr", "35 triệu", "1,2 tỷ", "1.5tr"     a unit word: here a single `,` or `.` is a decimal mark…
 *   "500k", "500 nghìn", "1.500k"             …unless exactly three digits follow it ("1.500k" = 1.500.000)
 *   "35.000.000 đ", "35000000 VND"            a currency mark at the end is ignored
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
    const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(text);
    const decimal = /^(\d+)(?:[.,](\d+))?$/.exec(text);
    if (grouped) value = Number(text.replace(/[.,]/g, '')) * scale;
    else if (decimal) value = scaled(decimal[1] ?? '', decimal[2] ?? '', scale);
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

/** Short amount for chart axes: "35 tr", "1,2 tỷ" / "35M", "1.2B" / "3500万", "1.2亿". */
export function formatMoneyShort(value: number, locale: Locale): string {
  if (locale === 'zh-CN') {
    if (value >= 1e8) return `${oneDecimal(value / 1e8, '.')}亿`;
    if (value >= 1e4) return `${oneDecimal(value / 1e4, '.')}万`;
    return String(value);
  }
  if (locale === 'vi') {
    if (value >= 1e9) return `${oneDecimal(value / 1e9, ',')} tỷ`;
    if (value >= 1e6) return `${oneDecimal(value / 1e6, ',')} tr`;
    if (value >= 1e3) return `${oneDecimal(value / 1e3, ',')}k`;
    return String(value);
  }
  if (value >= 1e9) return `${oneDecimal(value / 1e9, '.')}B`;
  if (value >= 1e6) return `${oneDecimal(value / 1e6, '.')}M`;
  if (value >= 1e3) return `${oneDecimal(value / 1e3, '.')}K`;
  return String(value);
}
