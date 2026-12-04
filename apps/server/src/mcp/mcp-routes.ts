/**
 * POST /mcp: the MCP endpoint a person's own AI uses (docs/mcp.md), with one of two bearer tokens:
 *
 * - a personal token `ht_…` made on the web page Connect AI (Claude Code and other MCP clients);
 * - while sign-in is configured, an access token of the IdP for the resource `{PUBLIC_URL}/mcp` (the Tunelo AI agent),
 *   scopes `ht:read` (= `read`) and `ht:write` (= `read_write`). Its `sub` is the account the web session of the same
 *   IdP account uses; an IdP account that never signed in here gets `{SERVER_NAME}_account_required`, never a new account.
 *
 * Only the `Authorization: Bearer` header authenticates: the session cookie and the same-origin check play no part, so
 * the router is mounted ahead of both. A browser cannot send that header cross-site without a CORS preflight, which
 * this server never grants for /mcp.
 *
 * - 401 with a Bearer challenge (naming the Protected Resource Metadata while sign-in is configured): no token, or one
 *   that is malformed, unknown, revoked, expired or not for this resource.
 * - 403 `insufficient_scope`: an IdP token with neither `ht:read` nor `ht:write`.
 * - 503 `auth-unavailable` (with `Retry-After`): the IdP's keys cannot be read to check an IdP token.
 * - 429 `rate-limited` (with `Retry-After`): more than MCP_CALLS_PER_MINUTE requests a minute with one personal token
 *   or one IdP account.
 * - 405 for anything but POST (stateless: no server stream, no session to end).
 * - 400 with a JSON-RPC error for a body that is not JSON (-32700), a batch or not one JSON-RPC request (-32600).
 */
import type { SecretCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import express, { type NextFunction, type Request, type RequestHandler, type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { ArtFiles } from '../art/art-files';
import { artContextFor } from '../art/art-store';
import { discoveryCache } from '../auth/auth-routes';
import { idpSignature } from '../auth/idp-signature';
import { existingAccountForSub } from '../auth/session';
import type { CareerCiphers } from '../career/career-context';
import type { ServerConfig } from '../config';
import { IDP_INTEL_SCOPE, tokenScopeOf, verifyIdpAccessToken } from './idp-access-token';
import { type IntelNotifier } from '../intel/intel-notify';
import { answer, jsonRpcRequestOf, RPC, rpcError } from './mcp-server';
import { IDP_MONEY_SCOPE } from './money-access';
import { resolveToken, TOKEN_PREFIX, type TokenScope } from './personal-tokens';
import { MCP_PATH, mcpResourceOf, refuse, registerMetadataRoutes } from './resource-metadata';
import type { ToolContext } from './tool-kit';

/** Requests per minute per personal token or IdP account: a conversation makes a few calls per message. */
export const MCP_CALLS_PER_MINUTE = 60;
/** Same as the web's forms: a long story is still far below. */
const MCP_BODY_LIMIT = '64kb';
const BEARER = /^Bearer +(\S+)$/i;

/** Who an authenticated request acts for, whichever token it came with. */
interface Caller {
  /** The rate limit's key: one personal token, or one IdP account. */
  readonly rateKey: string;
  readonly scope: TokenScope;
  /** May see and change amounts (money-access.ts). */
  readonly money: boolean;
  /** May hand over security news (the IdP scope `ht:intel`). */
  readonly intel: boolean;
  /** Holds `ht:intel` and neither `ht:read` nor `ht:write`: may call the intelligence tool only. */
  readonly intelOnly: boolean;
  /** The account's id; null for an IdP account that never signed in here. Looked up only when a method needs it. */
  readonly accountId: () => Promise<string | null>;
}

export function mcpRoutes(config: ServerConfig, db: Db, ciphers: CareerCiphers, secrets: SecretCipher, artFiles: ArtFiles, notifier: IntelNotifier | null = null, now: () => number = Date.now): Router {
  const router = express.Router();
  const auth = config.auth;
  const signature = auth ? idpSignature(auth.issuer, discoveryCache(auth.issuer), now) : null;
  const resource = mcpResourceOf(config);
  /** The caller of each authenticated request, kept off `res.locals` so it stays typed. */
  const callers = new WeakMap<Response, Caller>();
  registerMetadataRoutes(router, config);

  const tokenHint = auth
    ? 'Send Authorization: Bearer <token>: a personal token made on the web page Connect AI, or an access token from the sign-in server.'
    : 'Send Authorization: Bearer <personal token>; make one on the web page Connect AI.';
  const unauthorized = (res: Response, invalid: boolean): void => {
    refuse(res, config, invalid ? { status: 401, error: 'invalid_token', code: 'invalid-token', message: tokenHint } : { status: 401, code: 'token-required', message: tokenHint });
  };

  /** The caller of a personal token; null when it is malformed, unknown or revoked. */
  async function personalCaller(presented: string): Promise<Caller | null> {
    const holder = await resolveToken(db, presented, new Date(now()));
    if (!holder) return null;
    return { rateKey: `pt:${holder.tokenId}`, scope: holder.scope, money: holder.money, intel: false, intelOnly: false, accountId: () => Promise.resolve(holder.accountId) };
  }

  const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.set('Cache-Control', 'no-store');
    const header = req.headers.authorization;
    if (!header || !/^Bearer(?: |$)/i.test(header)) {
      unauthorized(res, false);
      return;
    }
    const presented = BEARER.exec(header)?.[1];
    if (!presented) {
      unauthorized(res, true);
      return;
    }
    // A personal token keeps its own path; anything else can only be an IdP token, and only while sign-in is on.
    if (presented.startsWith(TOKEN_PREFIX) || !auth || !signature) {
      const caller = await personalCaller(presented);
      if (!caller) {
        unauthorized(res, true);
        return;
      }
      callers.set(res, caller);
      next();
      return;
    }
    const check = await verifyIdpAccessToken(signature, presented, { issuer: auth.issuer, resource }, now());
    if (check.kind === 'unavailable') {
      res.set('Retry-After', '5').status(503).json({ error: 'auth-unavailable', message: 'Sign-in is not available yet; retry shortly.' });
      return;
    }
    if (check.kind === 'invalid') {
      unauthorized(res, true);
      return;
    }
    const { subject, scopes } = check.token;
    const intel = scopes.has(IDP_INTEL_SCOPE);
    const scope = tokenScopeOf(scopes) ?? (intel ? 'read' : null);
    if (!scope) {
      refuse(res, config, { status: 403, error: 'insufficient_scope', code: 'insufficient-scope', message: 'The access token carries none of ht:read, ht:write and ht:intel.' });
      return;
    }
    const intelOnly = intel && tokenScopeOf(scopes) === null;
    let accountId: Promise<string | null> | undefined;
    callers.set(res, { rateKey: `idp:${subject}`, scope, money: scopes.has(IDP_MONEY_SCOPE), intel, intelOnly, accountId: () => (accountId ??= existingAccountForSub(db, subject)) });
    next();
  };

  const perCaller: RequestHandler = rateLimit({
    windowMs: 60_000,
    limit: MCP_CALLS_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => callers.get(res)?.rateKey ?? 'unauthenticated',
    handler: (_req, res) => {
      res.set('Retry-After', '60').status(429).json({ error: 'rate-limited', message: `More than ${MCP_CALLS_PER_MINUTE} MCP requests a minute with this token; slow down.` });
    },
  });

  const parseJson = express.json({ limit: MCP_BODY_LIMIT });
  /** The JSON body, or a JSON-RPC parse error (413 when too large). */
  const jsonBody: RequestHandler = (req, res, next) => {
    parseJson(req, res, (error?: unknown) => {
      if (!error) return next();
      const status = typeof error === 'object' && error !== null && 'status' in error && error.status === 413 ? 413 : 400;
      res.status(status).json(rpcError(null, RPC.PARSE_ERROR, status === 413 ? `The body is larger than ${MCP_BODY_LIMIT}.` : 'The body is not valid JSON.'));
    });
  };

  router.all(MCP_PATH, authenticate, perCaller, (req, res, next) => {
    if (req.method === 'POST') return next();
    res.set('Allow', 'POST').status(405).json({ error: 'method-not-allowed', message: 'This MCP server is stateless: POST one JSON-RPC message per request.' });
  });

  router.post(MCP_PATH, jsonBody, async (req, res) => {
    const caller = callers.get(res);
    if (!caller) throw new Error('mcp: request reached the handler unauthenticated');
    const body: unknown = req.body;
    if (Array.isArray(body)) {
      res.status(400).json(rpcError(null, RPC.INVALID_REQUEST, 'Batches are not supported: send one JSON-RPC message per request.'));
      return;
    }
    const request = jsonRpcRequestOf(body);
    if (!request) {
      res.status(400).json(rpcError(null, RPC.INVALID_REQUEST, 'The body must be one JSON-RPC 2.0 request.'));
      return;
    }
    const { id } = request;
    // A notification (no id) is taken and not answered.
    if (id === undefined) {
      res.status(202).end();
      return;
    }
    const context = async (): Promise<ToolContext | null> => {
      const accountId = await caller.accountId();
      if (accountId === null) return null;
      return { career: { db, ...ciphers, accountId }, art: artContextFor(config, db, artFiles, secrets, accountId), publicUrl: config.publicUrl, scope: caller.scope, money: caller.money, intel: caller.intel, ...(notifier ? { notifyIntel: (accountId: string, hotIds: readonly string[]) => notifier.hot(accountId, hotIds, new Date(now())) } : {}) };
    };
    res.json(await answer({ ...request, id }, caller.scope, context, caller.intelOnly));
  });

  return router;
}
