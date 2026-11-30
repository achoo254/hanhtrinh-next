/**
 * Amounts inside free text (journal entries, salary notes), so they can be hidden like the amounts kept in money
 * fields. Found by how they are written, never in words ("ba mươi triệu"):
 *   "35tr", "1tr5", "630.000 đ", "1,2 tỷ", "$500", "3500万"   a number with a unit or currency
 *   "32 → 34 tr", "417,8 + 30,2 tr"                          every number that shares the unit
 *   "35.000.000"                                             two or more groups of three digits
 * A text with such an amount often drops the unit of the next ones ("327,4 tr / 296,5 tr; 2023: 389,2 / 373,8"), so
 * there every decimal number counts too, percentages aside. Hiding one number too many only costs a press on "show".
 */

const NUMBER = String.raw`\d+(?:[.,]\d+)*`;
const JOINED = String.raw`(?:\s*(?:[/+~→–—-]|->|đến|tới|lên|to|至|到)\s*${NUMBER}){0,3}`;
/** Not the tail of a word or of a longer number: the 2 of "P2", the 5 of "1,5". Chinese puts no space before one. */
const START = String.raw`(?<![\p{Script=Latin}\d]|\d[.,])`;
const UNIT = String.raw`(?:(?:triệu|trieu|nghìn|nghin|ngàn|ngan|tỷ|tỉ|ty|tr\d{0,3}|k|đồng|đ|vnđ|vnd|usd|million|billion|thousand)(?![\p{L}\d])|[mb](?![\p{L}\d])|[₫$]|[万亿元])`;
const AMOUNT = [
  String.raw`(?:[$₫]|(?<!\p{L})(?:usd|vnd|vnđ))\s*${NUMBER}${JOINED}(?:\s*${UNIT})*`,
  String.raw`${START}${NUMBER}${JOINED}(?:\s*${UNIT})+`,
  String.raw`${START}\d{1,3}(?:[.,]\d{3}){2,}(?![.,]?\d)`,
].join('|');
const DECIMAL = String.raw`${START}\d+(?:[.,]\d+)+(?![\d.,]*\s*%)`;

const AMOUNTS = new RegExp(AMOUNT, 'giu');
const AMOUNTS_AND_DECIMALS = new RegExp(`${AMOUNT}|${DECIMAL}`, 'giu');

export interface TextPart {
  readonly text: string;
  readonly amount: boolean;
}

/** Whether a text has an amount. Ask it of the whole text, then pass the answer on for each piece of it. */
export function mentionsMoney(text: string): boolean {
  return text.normalize('NFC').search(AMOUNTS) !== -1;
}

/** The text cut into amounts and what lies between them; `inMoneyText`: it belongs to a text that mentions money. */
export function splitAmounts(text: string, inMoneyText: boolean): TextPart[] {
  const normalized = text.normalize('NFC');
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of normalized.matchAll(inMoneyText ? AMOUNTS_AND_DECIMALS : AMOUNTS)) {
    if (match.index > end) parts.push({ text: normalized.slice(end, match.index), amount: false });
    parts.push({ text: match[0], amount: true });
    end = match.index + match[0].length;
  }
  if (end < normalized.length) parts.push({ text: normalized.slice(end), amount: false });
  return parts;
}

/** At most `max` characters, never ending inside an amount: without its unit it would no longer be found and hidden. */
export function truncateOutsideAmounts(text: string, max: number, inMoneyText: boolean): string {
  if (text.length <= max) return text;
  let kept = '';
  for (const part of splitAmounts(text, inMoneyText)) {
    if (kept.length + part.text.length > max) {
      if (!part.amount) kept += part.text.slice(0, max - kept.length);
      break;
    }
    kept += part.text;
  }
  return `${kept.trimEnd()}…`;
}
