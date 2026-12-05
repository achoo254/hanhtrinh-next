/**
 * Security news of one account (docs/intel.md). The text is sealed like the journal's, bound to its table, column and
 * row; the rest is metadata. Only items at or above the digest threshold are kept; the server decides the band.
 */
import { randomUUID } from 'node:crypto';
import { intelItems, type Db } from '@hanhtrinh/db';
import { and, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { sealedRowId, type CareerContext } from '../career/career-context';
import { openText, sealText } from '../career/private-text';
import type { TextField } from '@hanhtrinh/crypto';
import { bandOf, type IntelItemInput } from './intel-schemas';

/** How long a piece of news stays, from the last time a group mentioned it. */
export const INTEL_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** Most items one account keeps; the oldest go first. */
export const INTEL_CAP = 500;

const textField = (id: string): TextField => ({ table: 'intel_items', column: 'text', row: sealedRowId(id) });

type Row = typeof intelItems.$inferSelect;
export interface IntelItem {
  readonly id: string;
  readonly category: 'own' | 'trend';
  readonly band: 'hot' | 'digest';
  readonly trust: 'unverified' | 'sourced';
  /** 0 to 1. */
  readonly score: number;
  /** Null only when unreadable. */
  readonly text: string | null;
  readonly unreadable?: true;
  readonly cves: string[];
  readonly entities: string[];
  readonly linkHosts: string[];
  readonly chatCount: number;
  readonly firstSeenAt: Date;
  readonly lastSeenAt: Date;
  readonly read: boolean;
}

function itemOf(ctx: CareerContext, row: Row): IntelItem {
  const opened = openText(ctx, textField(row.id), row.text);
  const base = {
    id: row.id,
    category: row.category as IntelItem['category'],
    band: row.band as IntelItem['band'],
    trust: row.trust as IntelItem['trust'],
    score: row.score / 100,
    cves: row.cves,
    entities: row.entities,
    linkHosts: row.linkHosts,
    chatCount: row.chatCount,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    read: row.readAt !== null,
  };
  return opened === 'unreadable' ? { ...base, text: null, unreadable: true } : { ...base, text: opened.text };
}

export interface UpsertResult {
  readonly kept: number;
  /** Below the digest threshold: not kept. */
  readonly rejected: number;
  /** Items that are hot and whose Telegram message has not gone out. */
  readonly hotIds: string[];
}

/** Keeps the items at or above the digest threshold; an item the machine sends again (same key) updates its row. */
export async function upsertIntelItems(ctx: CareerContext, items: readonly IntelItemInput[], now: Date): Promise<UpsertResult> {
  let kept = 0;
  let rejected = 0;
  const hotIds: string[] = [];
  for (const item of items) {
    const band = bandOf(item.category, item.trust, item.score);
    if (band === null) {
      rejected += 1;
      continue;
    }
    const [existing] = await ctx.db.select().from(intelItems).where(and(eq(intelItems.accountId, ctx.accountId), eq(intelItems.itemKey, item.key)));
    const id = existing?.id ?? randomUUID();
    const values = {
      category: item.category,
      band,
      trust: item.trust,
      score: Math.round(item.score * 100),
      text: sealText(ctx, textField(id), item.text),
      cves: item.cves,
      entities: item.entities,
      linkHosts: item.linkHosts,
      chatCount: Math.max(item.chatCount, existing?.chatCount ?? 1),
      firstSeenAt: existing && existing.firstSeenAt < new Date(item.firstSeenAt) ? existing.firstSeenAt : new Date(item.firstSeenAt),
      lastSeenAt: existing && existing.lastSeenAt > new Date(item.lastSeenAt) ? existing.lastSeenAt : new Date(item.lastSeenAt),
    };
    if (existing) {
      // Newly hot: unread again and not yet announced. Otherwise what the person did with it stays.
      const becameHot = band === 'hot' && existing.band !== 'hot';
      await ctx.db
        .update(intelItems)
        .set({ ...values, ...(becameHot ? { readAt: null, notifiedAt: null } : {}) })
        .where(eq(intelItems.id, id));
      if (band === 'hot' && (becameHot || existing.notifiedAt === null)) hotIds.push(id);
    } else {
      await ctx.db.insert(intelItems).values({ id, accountId: ctx.accountId, itemKey: item.key, ...values, readAt: null, notifiedAt: null, createdAt: now });
      if (band === 'hot') hotIds.push(id);
    }
    kept += 1;
  }
  await prune(ctx.db, ctx.accountId, now);
  return { kept, rejected, hotIds };
}

/** Drops what is older than INTEL_KEEP_MS, then the oldest beyond INTEL_CAP. */
async function prune(db: Db, accountId: string, now: Date): Promise<void> {
  await db.delete(intelItems).where(and(eq(intelItems.accountId, accountId), lt(intelItems.lastSeenAt, new Date(now.getTime() - INTEL_KEEP_MS))));
  const over = await db
    .select({ id: intelItems.id })
    .from(intelItems)
    .where(eq(intelItems.accountId, accountId))
    .orderBy(desc(intelItems.lastSeenAt))
    .offset(INTEL_CAP);
  if (over.length > 0)
    await db.delete(intelItems).where(and(eq(intelItems.accountId, accountId), inArray(intelItems.id, over.map((o) => o.id))));
}

export async function markNotified(db: Db, accountId: string, ids: readonly string[], now: Date): Promise<void> {
  if (ids.length === 0) return;
  await db.update(intelItems).set({ notifiedAt: now }).where(and(eq(intelItems.accountId, accountId), inArray(intelItems.id, [...ids])));
}

export interface IntelFilter {
  readonly band?: 'hot' | 'digest';
  readonly category?: 'own' | 'trend';
  readonly unreadOnly?: boolean;
}

/** The account's items, most recently mentioned first (at most INTEL_CAP). */
export async function listIntel(ctx: CareerContext, filter: IntelFilter = {}): Promise<IntelItem[]> {
  const rows = await ctx.db
    .select()
    .from(intelItems)
    .where(
      and(
        eq(intelItems.accountId, ctx.accountId),
        filter.band ? eq(intelItems.band, filter.band) : undefined,
        filter.category ? eq(intelItems.category, filter.category) : undefined,
        filter.unreadOnly ? isNull(intelItems.readAt) : undefined,
      ),
    )
    .orderBy(desc(intelItems.lastSeenAt))
    .limit(INTEL_CAP);
  return rows.map((row) => itemOf(ctx, row));
}

/** One of the account's items, or null when the id is not theirs. */
export async function getIntel(ctx: CareerContext, id: string): Promise<IntelItem | null> {
  const [row] = await ctx.db.select().from(intelItems).where(and(eq(intelItems.accountId, ctx.accountId), eq(intelItems.id, id)));
  return row ? itemOf(ctx, row) : null;
}

export async function unreadHotCount(db: Db, accountId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(intelItems)
    .where(and(eq(intelItems.accountId, accountId), eq(intelItems.band, 'hot'), isNull(intelItems.readAt)));
  return row?.n ?? 0;
}

/** Marks one item (or, with no id, every unread one) read; false when the id is not this account's. */
export async function markRead(db: Db, accountId: string, id: string | null, now: Date): Promise<boolean> {
  const where = and(eq(intelItems.accountId, accountId), id === null ? isNull(intelItems.readAt) : eq(intelItems.id, id));
  const rows = await db.update(intelItems).set({ readAt: now }).where(where).returning({ id: intelItems.id });
  return id === null || rows.length > 0;
}

export async function removeIntel(db: Db, accountId: string, id: string): Promise<boolean> {
  const rows = await db.delete(intelItems).where(and(eq(intelItems.accountId, accountId), eq(intelItems.id, id))).returning({ id: intelItems.id });
  return rows.length > 0;
}

/** Marks every unread hot item read: what closing the dashboard banner does. */
export async function markHotRead(db: Db, accountId: string, now: Date): Promise<void> {
  await db.update(intelItems).set({ readAt: now }).where(and(eq(intelItems.accountId, accountId), eq(intelItems.band, 'hot'), isNull(intelItems.readAt)));
}
