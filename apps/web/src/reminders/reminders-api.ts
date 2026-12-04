/**
 * Reminders of the signed-in account (docs/reminders.md): its Telegram link (`/api/telegram`) and the in-app banners
 * (`/api/banners`). Every answer is read defensively: a malformed one is an ApiError `malformed`.
 */
import { ApiError, call } from '../api';

export interface TelegramStatus {
  /** False while the server has no bot: only the banners remind. */
  readonly enabled: boolean;
  readonly botUsername: string | null;
  readonly linked: boolean;
  /** ISO instant of the link; null when not linked. */
  readonly linkedAt: string | null;
  /** The bot was blocked, so the server removed the link. */
  readonly lost: boolean;
}

/** A one-time link code: the t.me address that opens the bot with it, valid until `expiresAt` (ISO instant). */
export interface TelegramLinkCode {
  readonly url: string;
  readonly expiresAt: string;
}

export type Banner =
  | { readonly id: string; readonly kind: 'quarter-review'; readonly year: number; readonly quarter: number }
  | { readonly id: string; readonly kind: 'new-year'; readonly year: number }
  | { readonly id: string; readonly kind: 'telegram-lost' }
  | { readonly id: string; readonly kind: 'intel-hot' };

type Rec = Readonly<Record<string, unknown>>;

function malformed(what: string): never {
  throw new ApiError(0, 'malformed', { what });
}

function record(value: unknown, what: string): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return malformed(what);
  // Checked just above: a non-null, non-array object, read only through the typed reads below.
  return value as Rec;
}

function str(o: Rec, key: string): string {
  const value = o[key];
  return typeof value === 'string' ? value : malformed(key);
}

function bool(o: Rec, key: string): boolean {
  const value = o[key];
  return typeof value === 'boolean' ? value : malformed(key);
}

const isInteger = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/** Only a Telegram address ever becomes the link the person clicks. */
const TELEGRAM_URL = /^https:\/\/t\.me\/[A-Za-z0-9_]+\?start=[A-Za-z0-9_-]+$/;

export function readTelegramStatus(value: unknown): TelegramStatus {
  const o = record(value, 'telegram');
  const botUsername = o.botUsername === null ? null : str(o, 'botUsername');
  const linkedAt = o.linkedAt === null ? null : str(o, 'linkedAt');
  return { enabled: bool(o, 'enabled'), botUsername, linked: bool(o, 'linked'), linkedAt, lost: bool(o, 'lost') };
}

export function readLinkCode(value: unknown): TelegramLinkCode {
  const o = record(value, 'link');
  const url = str(o, 'url');
  if (!TELEGRAM_URL.test(url)) return malformed('url');
  const expiresAt = str(o, 'expiresAt');
  if (Number.isNaN(new Date(expiresAt).getTime())) return malformed('expiresAt');
  return { url, expiresAt };
}

/** One banner, or null for a kind this page does not know (a newer server) or an item missing its period. */
export function readBanner(value: unknown): Banner | null {
  const o = record(value, 'banner');
  const id = str(o, 'id');
  switch (o.kind) {
    case 'quarter-review':
      return isInteger(o.year) && isInteger(o.quarter) && o.quarter >= 1 && o.quarter <= 4 ? { id, kind: 'quarter-review', year: o.year, quarter: o.quarter } : null;
    case 'new-year':
      return isInteger(o.year) ? { id, kind: 'new-year', year: o.year } : null;
    case 'telegram-lost':
      return { id, kind: 'telegram-lost' };
    case 'intel-hot':
      return { id, kind: 'intel-hot' };
    default:
      return null;
  }
}

export async function getTelegramStatus(): Promise<TelegramStatus> {
  return readTelegramStatus(await call('/api/telegram'));
}

/** A new link code; any older one stops working. 503 `telegram-disabled` without a bot. */
export async function createLinkCode(): Promise<TelegramLinkCode> {
  return readLinkCode(await call('/api/telegram/link', { method: 'POST' }));
}

export async function unlinkTelegram(): Promise<void> {
  await call('/api/telegram/link', { method: 'DELETE' });
}

export async function getBanners(): Promise<Banner[]> {
  const items = record(await call('/api/banners'), 'banners').items;
  if (!Array.isArray(items)) return malformed('items');
  return items.map(readBanner).filter((banner): banner is Banner => banner !== null);
}

export async function dismissBanner(id: string): Promise<void> {
  await call(`/api/banners/${encodeURIComponent(id)}/dismiss`, { method: 'POST' });
}
