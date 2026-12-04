/**
 * Telegram links, one-time link codes and in-app banners, each scoped to one account. The webhook side
 * (`useLinkCode`) finds the account from a code, which only its holder has seen.
 */
import { createHash, randomBytes } from 'node:crypto';
import { bannerDismissals, telegramLinkCodes, telegramLinks, type Db } from '@hanhtrinh/db';
import { and, eq, gt, inArray, lte } from 'drizzle-orm';
import { markHotRead, unreadHotCount } from '../intel/intel-repository';
import { bannerPeriods, type ReminderKind } from './reminder-periods';

/** How long the t.me button works after it was made. */
export const LINK_CODE_TTL_MS = 10 * 60_000;
/** Telegram's deep-link payload allows [A-Za-z0-9_-], up to 64 characters. */
const CODE_SHAPE = /^[A-Za-z0-9_-]{20,64}$/;
export const TELEGRAM_LOST_BANNER = 'telegram-lost';
/** Hot security news is waiting. Not stored as a dismissal: closing it marks the hot items read (see dismissBanner). */
export const INTEL_HOT_BANNER = 'intel-hot';

const hashCode = (code: string): string => createHash('sha256').update(code).digest('hex');

export interface TelegramStatus {
  readonly linked: boolean;
  readonly linkedAt: Date | null;
  /** The bot was blocked and the link removed: suggest linking again. */
  readonly lost: boolean;
}

export async function telegramStatus(db: Db, accountId: string): Promise<TelegramStatus> {
  const [row] = await db.select().from(telegramLinks).where(eq(telegramLinks.accountId, accountId));
  return { linked: row?.chatId != null, linkedAt: row?.chatId ? row.linkedAt : null, lost: row?.chatId == null && row?.lostAt != null };
}

/** A fresh code for the t.me button; older codes of the account stop working. */
export async function createLinkCode(db: Db, accountId: string, now: Date): Promise<{ code: string; expiresAt: Date }> {
  const code = randomBytes(24).toString('base64url');
  const expiresAt = new Date(now.getTime() + LINK_CODE_TTL_MS);
  await db.transaction(async (tx) => {
    await tx.delete(telegramLinkCodes).where(eq(telegramLinkCodes.accountId, accountId));
    await tx.insert(telegramLinkCodes).values({ codeHash: hashCode(code), accountId, expiresAt });
  });
  return { code, expiresAt };
}

/**
 * Links the chat to the account of a live code and uses the code up. Null for a code that is malformed, unknown,
 * used or expired. Linking a chat that another account had moves it here (one chat, one account).
 */
export async function useLinkCode(db: Db, code: string, chatId: string, now: Date): Promise<string | null> {
  if (!CODE_SHAPE.test(code)) return null;
  return db.transaction(async (tx) => {
    const [used] = await tx
      .delete(telegramLinkCodes)
      .where(and(eq(telegramLinkCodes.codeHash, hashCode(code)), gt(telegramLinkCodes.expiresAt, now)))
      .returning({ accountId: telegramLinkCodes.accountId });
    if (!used) return null;
    await tx.delete(telegramLinks).where(eq(telegramLinks.chatId, chatId));
    await tx
      .insert(telegramLinks)
      .values({ accountId: used.accountId, chatId, linkedAt: now, lostAt: null })
      .onConflictDoUpdate({ target: telegramLinks.accountId, set: { chatId, linkedAt: now, lostAt: null } });
    await tx.delete(bannerDismissals).where(and(eq(bannerDismissals.accountId, used.accountId), eq(bannerDismissals.bannerId, TELEGRAM_LOST_BANNER)));
    return used.accountId;
  });
}

/** Removes the link (the person unlinked, or wrote /stop to the bot). */
export async function unlinkTelegram(db: Db, accountId: string): Promise<void> {
  await db.delete(telegramLinks).where(eq(telegramLinks.accountId, accountId));
}

export async function unlinkChat(db: Db, chatId: string): Promise<boolean> {
  const rows = await db.delete(telegramLinks).where(eq(telegramLinks.chatId, chatId)).returning({ accountId: telegramLinks.accountId });
  return rows.length > 0;
}

/** The bot was blocked: keep a trace so the app suggests linking again. */
export async function markTelegramLost(db: Db, accountId: string, now: Date): Promise<void> {
  await db.update(telegramLinks).set({ chatId: null, lostAt: now }).where(eq(telegramLinks.accountId, accountId));
}

export async function purgeExpiredLinkCodes(db: Db, now: Date): Promise<void> {
  await db.delete(telegramLinkCodes).where(lte(telegramLinkCodes.expiresAt, now));
}

export interface Banner {
  /** A period id (`2026-Q4`, `2027-new-year`) or `telegram-lost`. */
  readonly id: string;
  readonly kind: ReminderKind | 'telegram-lost' | 'intel-hot';
  readonly year: number | null;
  readonly quarter: number | null;
}

/** Banners to show the account now: the reminder periods of the last days, and a lost Telegram link; minus the closed ones. */
export async function bannersFor(db: Db, accountId: string, now: Date): Promise<Banner[]> {
  const banners: Banner[] = bannerPeriods(now).map((p) => ({ id: p.id, kind: p.kind, year: p.year, quarter: p.quarter }));
  if ((await telegramStatus(db, accountId)).lost) banners.push({ id: TELEGRAM_LOST_BANNER, kind: 'telegram-lost', year: null, quarter: null });
  // Shown while hot news is unread; closed by reading it, never remembered as closed, so the next hot item shows again.
  const intelBanner: Banner[] = (await unreadHotCount(db, accountId)) > 0 ? [{ id: INTEL_HOT_BANNER, kind: 'intel-hot', year: null, quarter: null }] : [];
  if (banners.length === 0) return intelBanner;
  const closed = await db
    .select({ id: bannerDismissals.bannerId })
    .from(bannerDismissals)
    .where(and(eq(bannerDismissals.accountId, accountId), inArray(bannerDismissals.bannerId, banners.map((b) => b.id))));
  const closedIds = new Set(closed.map((c) => c.id));
  return [...intelBanner, ...banners.filter((b) => !closedIds.has(b.id))];
}

const BANNER_ID = /^(?:\d{4}-Q[1-4]|\d{4}-new-year|telegram-lost|intel-hot)$/;

export function isBannerId(value: string): boolean {
  return BANNER_ID.test(value);
}

export async function dismissBanner(db: Db, accountId: string, bannerId: string, now: Date): Promise<void> {
  if (bannerId === INTEL_HOT_BANNER) {
    await markHotRead(db, accountId, now);
    return;
  }
  await db.insert(bannerDismissals).values({ accountId, bannerId, dismissedAt: now }).onConflictDoNothing();
}
