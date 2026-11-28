/**
 * What every career repository function works in: the database, the money cipher and the one account it acts for.
 * Every query of a repository is filtered by `accountId`, so a caller (a route, later an MCP tool) can only ever reach
 * the data of the account it was built for. Routes never use drizzle directly.
 */
import type { MoneyCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export interface CareerContext {
  readonly db: Db;
  readonly cipher: MoneyCipher;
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

/** Whether a database error is a unique-constraint violation (Postgres 23505), wrapped by drizzle or not. */
export function isUniqueViolation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== 'object' || current === null) return false;
    if ('code' in current && current.code === '23505') return true;
    current = 'cause' in current ? current.cause : undefined;
  }
  return false;
}
