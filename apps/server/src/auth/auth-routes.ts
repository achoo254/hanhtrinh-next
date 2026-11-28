// Sign-in with a hoandat.com account: /auth/login (`&signup=1` from a sign-up button) sends the browser to auth.hoandat.com (Code + PKCE, scope
// openid profile email), /auth/callback exchanges the code (client_secret_basic), reads the name, picture and
// email from the userinfo endpoint, opens a session here and comes back to the page the person started from. Off
// until AUTH_CLIENT_SECRET is set.
import type { Db } from '@hanhtrinh/db';
import express, { type RequestHandler, type Router } from 'express';
import type { AuthConfig, ServerConfig } from '../config';
import { HttpError } from '../http-error';
import { codeChallenge, isLoginLang, newLoginState, openState, safeReturnPath, sealState, subFromIdToken, withLoginResult } from './oidc-login';
import { accountForSub, accountProfile, clearSessionCookie, createSession, deleteSession, readCookie, readSessionToken, sessionAccount, setSessionCookie } from './session';
import { EMPTY_PROFILE, fetchProfile, type AccountProfile } from './userinfo';

const STATE_COOKIE = 'hanhtrinh_login';

export interface Discovery {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  /** Missing at an IdP without userinfo: sign-in still works, with no name or picture. */
  readonly userinfo_endpoint?: string;
  /** The IdP's signing keys, read only to check its account-deletion notices (auth/account-deleted.ts). */
  readonly jwks_uri?: string;
}

function isDiscovery(value: unknown): value is Discovery {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.issuer === 'string' &&
    typeof v.authorization_endpoint === 'string' &&
    typeof v.token_endpoint === 'string' &&
    (v.userinfo_endpoint === undefined || typeof v.userinfo_endpoint === 'string') &&
    (v.jwks_uri === undefined || typeof v.jwks_uri === 'string')
  );
}

/** The IdP's endpoints, cached for an hour. */
export function discoveryCache(issuer: string): () => Promise<Discovery> {
  let cached: { at: number; doc: Discovery } | null = null;
  return async () => {
    if (cached && Date.now() - cached.at < 3_600_000) return cached.doc;
    const res = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`discovery ${res.status}`);
    const doc: unknown = await res.json();
    if (!isDiscovery(doc) || doc.issuer !== issuer) throw new Error('discovery document does not match the issuer');
    cached = { at: Date.now(), doc };
    return doc;
  };
}

interface TokenResult {
  readonly status: number;
  readonly idToken: string | null;
  readonly accessToken: string | null;
}

function stringField(body: unknown, key: string): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

async function exchangeCode(auth: AuthConfig, discovery: Discovery, code: string, verifier: string): Promise<TokenResult> {
  const basic = Buffer.from(`${encodeURIComponent(auth.clientId)}:${encodeURIComponent(auth.clientSecret)}`).toString('base64');
  const res = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: auth.redirectUri, code_verifier: verifier }),
    signal: AbortSignal.timeout(10_000),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) return { status: res.status, idToken: null, accessToken: null };
  return { status: res.status, idToken: stringField(body, 'id_token'), accessToken: stringField(body, 'access_token') };
}

/** The profile from userinfo; null (keep the stored one) when the IdP has no endpoint or the call fails. */
async function profileAtSignIn(discovery: Discovery, accessToken: string | null, sub: string): Promise<AccountProfile | null> {
  if (!discovery.userinfo_endpoint || !accessToken) return null;
  try {
    const profile = await fetchProfile(discovery.userinfo_endpoint, accessToken, sub);
    if (!profile) console.warn('userinfo answered for another subject; profile not updated');
    return profile;
  } catch (error) {
    console.warn(`userinfo failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

export function authRoutes(config: ServerConfig, db: Db): Router {
  const router = express.Router();
  const auth = config.auth;
  const discover = auth ? discoveryCache(auth.issuer) : null;
  const stateCookie = { httpOnly: true, secure: config.nodeEnv === 'production', sameSite: 'lax' as const, path: '/auth' };

  router.get('/auth/login', async (req, res) => {
    const returnTo = safeReturnPath(req.query.return);
    const lang = isLoginLang(req.query.lang) ? req.query.lang : 'vi';
    // `signup=1`: the person pressed a sign-up button, so the account service opens on making an account
    // (`prompt=create`); a plain sign-in never sends it.
    const signUp = req.query.signup === '1';
    if (!auth || !discover) {
      res.redirect(withLoginResult(returnTo, 'unavailable'));
      return;
    }
    try {
      const d = await discover();
      const s = newLoginState(returnTo, lang);
      res.cookie(STATE_COOKIE, sealState(s, auth.clientSecret), { ...stateCookie, maxAge: 600_000 });
      const url = new URL(d.authorization_endpoint);
      url.search = new URLSearchParams({
        client_id: auth.clientId,
        redirect_uri: auth.redirectUri,
        response_type: 'code',
        scope: 'openid profile email',
        state: s.state,
        nonce: s.nonce,
        code_challenge: codeChallenge(s.verifier),
        code_challenge_method: 'S256',
        ui_locales: lang,
        ...(signUp ? { prompt: 'create' } : {}),
      }).toString();
      res.redirect(url.href);
    } catch (error) {
      console.warn(`sign-in start failed: ${error instanceof Error ? error.message : String(error)}`);
      res.redirect(withLoginResult(returnTo, 'fail'));
    }
  });

  router.get('/auth/callback', async (req, res) => {
    const s = auth ? openState(readCookie(req, STATE_COOKIE), auth.clientSecret) : null;
    res.clearCookie(STATE_COOKIE, stateCookie);
    const back = (result: string): void => res.redirect(withLoginResult(s?.returnTo ?? '/', result));
    if (!auth || !discover || !s || req.query.state !== s.state || typeof req.query.code !== 'string') {
      back('fail');
      return;
    }
    try {
      const d = await discover();
      const token = await exchangeCode(auth, d, req.query.code, s.verifier);
      const sub = token.idToken ? subFromIdToken(token.idToken, { issuer: d.issuer, clientId: auth.clientId, nonce: s.nonce }) : null;
      if (!sub) {
        console.warn(`sign-in rejected (token endpoint ${token.status})`);
        back('fail');
        return;
      }
      const now = new Date();
      const accountId = await accountForSub(db, sub, now, await profileAtSignIn(d, token.accessToken, sub));
      setSessionCookie(res, config, await createSession(db, accountId, now));
      res.redirect(s.returnTo);
    } catch (error) {
      console.warn(`sign-in failed: ${error instanceof Error ? error.message : String(error)}`);
      back('fail');
    }
  });

  router.post('/auth/logout', async (req, res) => {
    const token = readSessionToken(req, config);
    if (token) await deleteSession(db, token);
    clearSessionCookie(res, config);
    res.status(204).end();
  });

  router.get('/api/me', async (req, res) => {
    const token = readSessionToken(req, config);
    const accountId = token ? await sessionAccount(db, token, new Date()) : null;
    const profile = accountId ? await accountProfile(db, accountId) : EMPTY_PROFILE;
    // Name and email of the signed-in account: never kept by a browser or proxy cache.
    res.set('Cache-Control', 'no-store').json({ signedIn: accountId !== null, signInAvailable: auth !== null, ...profile });
  });

  return router;
}

/** Requires a live session; puts the account id on `res.locals.accountId`. */
export function requireAccount(config: ServerConfig, db: Db): RequestHandler {
  return async (req, res, next) => {
    const token = readSessionToken(req, config);
    const accountId = token ? await sessionAccount(db, token, new Date()) : null;
    if (!accountId) throw new HttpError(401, 'sign-in-required');
    res.locals.accountId = accountId;
    next();
  };
}

/** The account id `requireAccount` put on the response. */
export function accountOf(locals: Record<string, unknown>): string {
  const id = locals.accountId;
  if (typeof id !== 'string') throw new HttpError(401, 'sign-in-required');
  return id;
}
