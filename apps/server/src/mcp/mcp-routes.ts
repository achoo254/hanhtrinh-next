/**
 * POST /mcp: the MCP endpoint a person's own AI (Claude Code) uses with one of their personal tokens (docs/mcp.md).
 * Only the `Authorization: Bearer ht_…` header authenticates: the session cookie and the same-origin check play no
 * part, so the router is mounted ahead of both. A browser cannot send that header cross-site without a CORS preflight,
 * which this server never grants.
 *
 * - 401 with `WWW-Authenticate: Bearer`: no token, or one that is malformed, unknown or revoked.
 * - 429 `rate-limited` (with `Retry-After`): more than MCP_CALLS_PER_MINUTE requests a minute with one token.
 * - 405 for anything but POST (stateless: no server stream, no session to end).
 * - 400 with a JSON-RPC error for a body that is not JSON (-32700), a batch or not one JSON-RPC request (-32600).
 */
import type { MoneyCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import type { ArtFiles } from '../art/art-files';
import express, { type NextFunction, type Request, type RequestHandler, type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { answer, jsonRpcRequestOf, RPC, rpcError } from './mcp-server';
import { resolveToken, type TokenHolder } from './personal-tokens';
import { SERVER_NAME } from './tool-kit';

export const MCP_PATH = '/mcp';
/** Requests per minute per token: a conversation makes a few calls per message. */
export const MCP_CALLS_PER_MINUTE = 60;
/** Same as the web's forms: a long story is still far below. */
const MCP_BODY_LIMIT = '64kb';
const BEARER = /^Bearer +(\S+)$/i;

function unauthorized(res: Response, invalid: boolean): void {
  const challenge = invalid ? `Bearer realm="${SERVER_NAME}", error="invalid_token"` : `Bearer realm="${SERVER_NAME}"`;
  res
    .status(401)
    .set('WWW-Authenticate', challenge)
    .json({ error: invalid ? 'invalid-token' : 'token-required', message: 'Send Authorization: Bearer <personal token>; make one on the web page Connect AI.' });
}

export function mcpRoutes(db: Db, cipher: MoneyCipher, artFiles: ArtFiles, publicUrl: string): Router {
  const router = express.Router();
  /** The token of each authenticated request, kept off `res.locals` so it stays typed. */
  const holders = new WeakMap<Response, TokenHolder>();

  const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.set('Cache-Control', 'no-store');
    const header = req.headers.authorization;
    if (!header || !/^Bearer(?: |$)/i.test(header)) {
      unauthorized(res, false);
      return;
    }
    const presented = BEARER.exec(header)?.[1];
    const holder = presented ? await resolveToken(db, presented, new Date()) : null;
    if (!holder) {
      unauthorized(res, true);
      return;
    }
    holders.set(res, holder);
    next();
  };

  const perToken: RequestHandler = rateLimit({
    windowMs: 60_000,
    limit: MCP_CALLS_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => holders.get(res)?.tokenId ?? 'unauthenticated',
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

  router.all(MCP_PATH, authenticate, perToken, (req, res, next) => {
    if (req.method === 'POST') return next();
    res.set('Allow', 'POST').status(405).json({ error: 'method-not-allowed', message: 'This MCP server is stateless: POST one JSON-RPC message per request.' });
  });

  router.post(MCP_PATH, jsonBody, async (req, res) => {
    const holder = holders.get(res);
    if (!holder) throw new Error('mcp: request reached the handler unauthenticated');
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
    res.json(await answer({ ...request, id }, { career: { db, cipher, accountId: holder.accountId }, art: { db, files: artFiles, accountId: holder.accountId }, publicUrl, scope: holder.scope }));
  });

  return router;
}
