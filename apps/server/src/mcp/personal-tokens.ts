/**
 * Personal tokens: how a person's own AI (Claude Code) reaches their career data over MCP. A token is `ht_` and 43
 * base64url characters (256 random bits), shown once when made; only its sha256 and last four characters are stored.
 * Each account may hold up to MAX_ACTIVE_TOKENS live tokens, each `read` or `read_write`, with or without the money
 * permission (money-access.ts), and with an expiry (TOKEN_LIFETIMES_DAYS, or none). Every function here is
 * scoped to one account, except `resolveToken`, which finds the account a presented token belongs to.
 */
import { createHash, randomBytes } from 'node:crypto';
import { personalTokens, TOKEN_SCOPES, type Db } from '@hanhtrinh/db';
import { and, count, desc, eq, gt, isNotNull, isNull, notInArray, or } from 'drizzle-orm';
import { HttpError } from '../http-error';

export { TOKEN_SCOPES };
export type TokenScope = (typeof TOKEN_SCOPES)[number];

export const TOKEN_PREFIX = 'ht_';
const TOKEN_SHAPE = /^ht_[A-Za-z0-9_-]{43}$/;
/** Live tokens one account may hold: one per device or agent, with room to spare. */
export const MAX_ACTIVE_TOKENS = 20;
/** Revoked rows an account keeps (older ones are deleted when a token is made), so revoking in a loop cannot grow the table. */
const KEPT_REVOKED_TOKENS = 20;
/** How long a new token may live, in days; null in place of one never expires. The web offers 90 first. */
export const TOKEN_LIFETIMES_DAYS = [30, 90, 365] as const;
export const DEFAULT_TOKEN_LIFETIME_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** `last_used_at` is written at most this often per token. */
const LAST_USED_RESOLUTION_MS = 60_000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** What the web page lists of a token: never the token or its hash. */
export interface TokenInfo {
  readonly id: string;
  readonly name: string;
  readonly scope: TokenScope;
  /** May see and change amounts. */
  readonly money: boolean;
  readonly last4: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
  /** Null: never expires. */
  readonly expiresAt: Date | null;
}

const infoColumns = {
  id: personalTokens.id,
  name: personalTokens.name,
  scope: personalTokens.scope,
  money: personalTokens.canReadMoney,
  last4: personalTokens.last4,
  createdAt: personalTokens.createdAt,
  lastUsedAt: personalTokens.lastUsedAt,
  expiresAt: personalTokens.expiresAt,
};

const isScope = (value: string): value is TokenScope => TOKEN_SCOPES.some((scope) => scope === value);

/** A stored scope, which the database CHECK keeps to TOKEN_SCOPES; anything else is treated as the narrower `read`. */
const scopeOf = (value: string): TokenScope => (isScope(value) ? value : 'read');

const toInfo = (row: { scope: string } & Omit<TokenInfo, 'scope'>): TokenInfo => ({ ...row, scope: scopeOf(row.scope) });

/** Not revoked and not expired at `now`. */
const live = (now: Date) => and(isNull(personalTokens.revokedAt), or(isNull(personalTokens.expiresAt), gt(personalTokens.expiresAt, now)));

/** The account's live tokens, latest first. */
export async function listTokens(db: Db, accountId: string, now: Date = new Date()): Promise<TokenInfo[]> {
  const rows = await db
    .select(infoColumns)
    .from(personalTokens)
    .where(and(eq(personalTokens.accountId, accountId), live(now)))
    .orderBy(desc(personalTokens.createdAt), desc(personalTokens.id));
  return rows.map(toInfo);
}

/**
 * Makes a token; the token itself is only in this answer. 409 `too-many-tokens` (with `limit`) when the account
 * already holds MAX_ACTIVE_TOKENS live ones (checked outside a transaction: two racing creates may pass by one).
 */
export interface TokenCreateInput {
  readonly name: string;
  readonly scope: TokenScope;
  /** May see and change amounts; off unless asked for. */
  readonly money?: boolean;
  /** One of TOKEN_LIFETIMES_DAYS, or null for never; DEFAULT_TOKEN_LIFETIME_DAYS when left out. */
  readonly lifetimeDays?: (typeof TOKEN_LIFETIMES_DAYS)[number] | null;
}

export async function createToken(db: Db, accountId: string, input: TokenCreateInput, now: Date): Promise<{ token: string; info: TokenInfo }> {
  const [held] = await db
    .select({ n: count() })
    .from(personalTokens)
    .where(and(eq(personalTokens.accountId, accountId), live(now)));
  if ((held?.n ?? 0) >= MAX_ACTIVE_TOKENS) throw new HttpError(409, 'too-many-tokens', { limit: MAX_ACTIVE_TOKENS });
  await pruneRevoked(db, accountId);
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  const lifetime = input.lifetimeDays === undefined ? DEFAULT_TOKEN_LIFETIME_DAYS : input.lifetimeDays;
  const [row] = await db
    .insert(personalTokens)
    .values({
      accountId,
      name: input.name,
      scope: input.scope,
      canReadMoney: input.money ?? false,
      expiresAt: lifetime === null ? null : new Date(now.getTime() + lifetime * DAY_MS),
      tokenHash: hashToken(token),
      last4: token.slice(-4),
      createdAt: now,
    })
    .returning(infoColumns);
  if (!row) throw new Error('personal token insert returned no row');
  return { token, info: toInfo(row) };
}

/** Deletes the account's revoked tokens beyond the latest KEPT_REVOKED_TOKENS. */
async function pruneRevoked(db: Db, accountId: string): Promise<void> {
  const revoked = and(eq(personalTokens.accountId, accountId), isNotNull(personalTokens.revokedAt));
  const kept = await db.select({ id: personalTokens.id }).from(personalTokens).where(revoked).orderBy(desc(personalTokens.revokedAt)).limit(KEPT_REVOKED_TOKENS);
  if (kept.length < KEPT_REVOKED_TOKENS) return;
  await db.delete(personalTokens).where(
    and(
      revoked,
      notInArray(
        personalTokens.id,
        kept.map((k) => k.id),
      ),
    ),
  );
}

/** Revokes one of the account's live tokens for good; false when it has no such live token. */
export async function revokeToken(db: Db, accountId: string, id: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(personalTokens)
    .set({ revokedAt: now })
    .where(and(eq(personalTokens.accountId, accountId), eq(personalTokens.id, id), isNull(personalTokens.revokedAt)))
    .returning({ id: personalTokens.id });
  return rows.length > 0;
}

/** Who a presented token acts for. */
export interface TokenHolder {
  readonly tokenId: string;
  readonly accountId: string;
  readonly scope: TokenScope;
  readonly money: boolean;
}

/**
 * The live token `presented` is, recording its use (at most once a minute); null for anything else: malformed,
 * unknown, revoked or expired. Looked up by hash, so no comparison of secrets happens in this process.
 */
export async function resolveToken(db: Db, presented: string, now: Date): Promise<TokenHolder | null> {
  if (!TOKEN_SHAPE.test(presented)) return null;
  const [row] = await db
    .select({ id: personalTokens.id, accountId: personalTokens.accountId, scope: personalTokens.scope, money: personalTokens.canReadMoney, lastUsedAt: personalTokens.lastUsedAt })
    .from(personalTokens)
    .where(and(eq(personalTokens.tokenHash, hashToken(presented)), live(now)));
  if (!row) return null;
  if (row.lastUsedAt === null || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_RESOLUTION_MS) {
    await db.update(personalTokens).set({ lastUsedAt: now }).where(eq(personalTokens.id, row.id));
  }
  return { tokenId: row.id, accountId: row.accountId, scope: scopeOf(row.scope), money: row.money };
}
