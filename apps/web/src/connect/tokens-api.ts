/**
 * Personal tokens of the signed-in account (`/api/tokens`, docs/mcp.md) and the command that connects Claude Code
 * with one. The token itself only ever comes back from `createToken`; lists carry its last four characters.
 */
import { ApiError, call, jsonInit } from '../api';
import { brand } from '../brand';

export const TOKEN_SCOPES = ['read_write', 'read'] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];
/** How long a new token lives, as the form offers it: days, or never. The server's default is 90. */
export const TOKEN_LIFETIMES = ['90', '30', '365', 'never'] as const;
export type TokenLifetime = (typeof TOKEN_LIFETIMES)[number];

export interface TokenInfo {
  readonly id: string;
  readonly name: string;
  readonly scope: TokenScope;
  /** May see and change amounts (income, salary, income goals). */
  readonly money: boolean;
  readonly last4: string;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  /** Null: never expires. */
  readonly expiresAt: string | null;
}

export interface CreatedToken {
  readonly token: string;
  readonly info: TokenInfo;
}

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

export function readToken(value: unknown): TokenInfo {
  const o = record(value, 'token');
  const scope = TOKEN_SCOPES.find((s) => s === o.scope) ?? malformed('scope');
  const lastUsedAt = o.lastUsedAt === null ? null : str(o, 'lastUsedAt');
  const expiresAt = o.expiresAt === null ? null : str(o, 'expiresAt');
  const money = typeof o.money === 'boolean' ? o.money : malformed('money');
  return { id: str(o, 'id'), name: str(o, 'name'), scope, money, last4: str(o, 'last4'), createdAt: str(o, 'createdAt'), lastUsedAt, expiresAt };
}

export async function listTokens(): Promise<TokenInfo[]> {
  const items = record(await call('/api/tokens'), 'list').items;
  return Array.isArray(items) ? items.map(readToken) : malformed('items');
}

export async function createToken(input: {
  readonly name: string;
  readonly scope: TokenScope;
  readonly money: boolean;
  readonly lifetime: TokenLifetime;
}): Promise<CreatedToken> {
  const { lifetime, ...rest } = input;
  const body = { ...rest, lifetimeDays: lifetime === 'never' ? null : Number(lifetime) };
  const o = record(await call('/api/tokens', jsonInit('POST', body)), 'created');
  return { token: str(o, 'token'), info: readToken(o.info) };
}

export async function revokeToken(id: string): Promise<void> {
  await call(`/api/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** The MCP server's name in the client: the first label of the web host (`hostTemplates.web`). */
export const MCP_SERVER_NAME = brand.hostTemplates.web.split('.')[0] ?? 'career';

/** The command that adds this server to Claude Code, for the MCP endpoint of `origin` (this site). */
export function mcpAddCommand(origin: string, token: string): string {
  return `claude mcp add --transport http ${MCP_SERVER_NAME} ${origin}/mcp --header "Authorization: Bearer ${token}"`;
}
