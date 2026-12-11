/**
 * What every career repository function works in: the database, the ciphers and the one account it acts for.
 * Every query of a repository is filtered by `accountId`, so a caller (a route, later an MCP tool) can only ever reach
 * the data of the account it was built for. Routes never use drizzle directly.
 */
import type { MoneyCipher, TextCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import { and, count, eq, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { HttpError } from '../http-error';

export interface CareerCiphers {
  /** Amounts. */
  readonly cipher: MoneyCipher;
  /** Private text (private-text.ts). */
  readonly texts: TextCipher;
}

export interface CareerContext extends CareerCiphers {
  readonly db: Db;
  readonly accountId: string;
}

/**
 * A kind of career record addressed by id, always within `ctx.accountId`. `null` / `false` mean "no such record of
 * this account": another account's id answers exactly like an id that does not exist.
 */
export interface CareerCollection<Create, Patch, Item> {
  list(ctx: CareerContext): Promise<Item[]>;
  get(ctx: CareerContext, id: string): Promise<Item | null>;
  create(ctx: CareerContext, input: Create): Promise<Item>;
  update(ctx: CareerContext, id: string, patch: Patch): Promise<Item | null>;
  remove(ctx: CareerContext, id: string): Promise<boolean>;
}

/** `account_id = me AND id = $id`: the only way a career row is addressed by id. */
export function ownedRow(table: { readonly accountId: AnyPgColumn; readonly id: AnyPgColumn }, accountId: string, id: string): SQL {
  return and(eq(table.accountId, accountId), eq(table.id, id)) ?? sql`false`;
}

/**
 * A row's id as ciphertexts are bound to it: the lowercase form the database gives back. A request may name the row
 * in uppercase, which Postgres takes as the same uuid, and what is sealed for it must open when read.
 */
export const sealedRowId = (id: string): string => id.toLowerCase();

/**
 * Most records one account may keep of one kind: far above a career's worth, low enough that a runaway client or a
 * script cannot fill the database. The journal, written often, gets more.
 */
export const RECORD_CAP = 500;
export const JOURNAL_RECORD_CAP = 5000;
/** Work items pile up as they are finished, like the journal. */
export const WORK_ITEM_RECORD_CAP = 5000;
/** Entries of time: a few a day for years. */
export const WORK_TIME_RECORD_CAP = 20000;
/** Follow-ups pile up as they are closed, like work items. */
export const WORK_FOLLOW_UP_RECORD_CAP = 5000;

/**
 * 409 `too-many-records` (with the `limit`) when the account already holds `cap` rows of `table`. Checked before an
 * insert, outside a transaction: two creates racing at the cap can pass it by one each, which is fine for a cap meant
 * against abuse, not as an exact quota.
 */
export async function ensureRoomFor(ctx: CareerContext, table: PgTable & { readonly accountId: AnyPgColumn }, cap: number): Promise<void> {
  const [row] = await ctx.db.select({ n: count() }).from(table).where(eq(table.accountId, ctx.accountId));
  if ((row?.n ?? 0) >= cap) throw new HttpError(409, 'too-many-records', { limit: cap });
}
