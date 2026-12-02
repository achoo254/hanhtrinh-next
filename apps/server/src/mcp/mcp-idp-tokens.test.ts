/**
 * POST /mcp with the IdP's access tokens (a fake IdP publishing a local ES256 key), the way the Tunelo AI agent calls:
 * discovery (Protected Resource Metadata, the Bearer challenge naming it), which tokens pass (audience, issuer, expiry,
 * type, signature), scopes mapped onto the personal tokens' (`ht:read` cannot write), an IdP account that never signed
 * in here, and personal tokens still working beside them.
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { accounts } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { ACCOUNT_REQUIRED, RPC } from './mcp-server';
import { createToken } from './personal-tokens';

const SECRET = 's'.repeat(40);
const KID = 'fake-key-1';
const b64url = (value: Buffer | string): string => Buffer.from(value).toString('base64url');

interface AccessTokenOptions {
  readonly claims?: Record<string, unknown>;
  readonly typ?: string;
  readonly how?: 'valid' | 'stranger';
}

/** A stand-in for auth.hoandat.com: discovery, its JWKS, and access tokens signed with its key. */
async function startFakeIdp(): Promise<{ issuer: string; accessToken(sub: string, audience: string, scope: string, options?: AccessTokenOptions): string; close(): Promise<void> }> {
  const key = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const app = express();
  let issuer = '';
  app.get('/.well-known/openid-configuration', (_req, res) => {
    res.json({ issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` });
  });
  app.get('/jwks', (_req, res) => {
    res.json({ keys: [{ ...key.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'ES256', use: 'sig' }] });
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    issuer,
    accessToken(sub, audience, scope, { claims = {}, typ = 'at+jwt', how = 'valid' } = {}) {
      const now = Math.floor(Date.now() / 1000);
      const payload = { iss: issuer, aud: audience, sub, scope, client_id: 'tunelo-agent', iat: now, exp: now + 600, ...claims };
      const head = b64url(JSON.stringify({ alg: 'ES256', kid: KID, typ }));
      const body = b64url(JSON.stringify(payload));
      const signature = sign('sha256', Buffer.from(`${head}.${body}`), { key: (how === 'valid' ? key : stranger).privateKey, dsaEncoding: 'ieee-p1363' });
      return `${head}.${body}.${b64url(signature)}`;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let idp: Awaited<ReturnType<typeof startFakeIdp>>;
let app: TestApp;
let alice: { accountId: string; cookie: string };
let resource = '';

beforeAll(async () => {
  idp = await startFakeIdp();
  app = await startTestApp({ auth: loadConfig({ NODE_ENV: 'test', AUTH_ISSUER: idp.issuer, AUTH_CLIENT_SECRET: SECRET }).auth });
  resource = `${app.config.publicUrl}/mcp`;
  alice = await app.signIn('alice-sub');
});
afterAll(async () => {
  await app.close();
  await idp.close();
});

const tokenFor = (sub: string, scope = 'ht:read ht:write', options?: AccessTokenOptions): string => idp.accessToken(sub, resource, scope, options);

let nextId = 1;
function rpc(token: string | null, method: string, params?: object) {
  const req = app.http().post('/mcp').set('Content-Type', 'application/json');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send({ jsonrpc: '2.0', id: nextId++, method, ...(params ? { params } : {}) });
}

interface ToolAnswer {
  isError: boolean;
  structuredContent?: Record<string, unknown>;
  content: { type: string; text: string }[];
}

async function callTool(token: string, name: string, args: object = {}): Promise<ToolAnswer> {
  const res = await rpc(token, 'tools/call', { name, arguments: args });
  expect(res.status).toBe(200);
  expect(res.body, JSON.stringify(res.body)).toHaveProperty('result');
  return (res.body as { result: ToolAnswer }).result;
}

describe('discovery', () => {
  it('publishes its Protected Resource Metadata at both well-known paths, readable from any origin', async () => {
    for (const path of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
      const res = await app.http().get(path);
      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('*');
      expect(res.body).toEqual({
        resource,
        authorization_servers: [idp.issuer],
        scopes_supported: ['ht:read', 'ht:write'],
        bearer_methods_supported: ['header'],
        resource_name: 'Hành Trình MCP',
      });
    }
  });

  it('answers 401 without a token, with a challenge naming the scopes and the metadata', async () => {
    const res = await rpc(null, 'ping');
    expect(res.status).toBe(401);
    const challenge = res.headers['www-authenticate'] ?? '';
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain('scope="ht:read ht:write"');
    expect(challenge).toContain(`resource_metadata="${app.config.publicUrl}/.well-known/oauth-protected-resource/mcp"`);
    expect(challenge).not.toContain('error=');
  });
});

describe('IdP access tokens', () => {
  const nowS = (): number => Math.floor(Date.now() / 1000);

  it.each([
    ['another audience', () => idp.accessToken('alice-sub', 'https://kb.hoandat.com/mcp', 'ht:read')],
    ['another issuer', () => tokenFor('alice-sub', 'ht:read', { claims: { iss: 'https://evil.example.test' } })],
    ['an expired token', () => tokenFor('alice-sub', 'ht:read', { claims: { iat: nowS() - 7200, exp: nowS() - 3600 } })],
    ['an ID token (typ JWT)', () => tokenFor('alice-sub', 'ht:read', { typ: 'JWT' })],
    ['a key the IdP never published', () => tokenFor('alice-sub', 'ht:read', { how: 'stranger' })],
    ['no subject', () => tokenFor('alice-sub', 'ht:read', { claims: { sub: undefined } })],
    ['an opaque string', () => 'not-a-jwt'],
  ])('refuses %s with 401 invalid_token', async (_label, make) => {
    const res = await rpc(make(), 'ping');
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toContain('error="invalid_token"');
    expect(res.body).toMatchObject({ error: 'invalid-token' });
  });

  it('refuses a token with no ht scope with 403 insufficient_scope', async () => {
    const res = await rpc(tokenFor('alice-sub', 'kb:read'), 'ping');
    expect(res.status).toBe(403);
    expect(res.headers['www-authenticate']).toContain('error="insufficient_scope"');
  });

  it('without ht:money a token neither reads nor writes amounts', async () => {
    const token = tokenFor('alice-sub', 'ht:read ht:write');
    for (const [name, args] of [
      ['compare_income_years', { yearA: 2024, yearB: 2024 }],
      ['set_income_year', { year: 2035, netActual: 1 }],
    ] as const) {
      const refused = await callTool(token, name, args);
      expect(refused.isError, name).toBe(true);
      expect(JSON.stringify(refused.content)).toContain('money_scope_required');
    }
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/income-years/2035')).status).toBe(404);
  });

  it('a valid token reads the account its IdP account signs in to on the web', async () => {
    expect((await apiRequest(app, alice.cookie, 'PUT', '/api/income-years/2024', { netActual: 450_000_000 })).status).toBe(200);
    const token = tokenFor('alice-sub', 'ht:read ht:money');
    expect((await rpc(token, 'ping')).body).toMatchObject({ result: {} });
    const compared = await callTool(token, 'compare_income_years', { yearA: 2024, yearB: 2024 });
    expect(compared.isError, JSON.stringify(compared.content)).toBe(false);
    expect(compared.structuredContent).toMatchObject({ yearA: { year: 2024, netActual: 450_000_000 } });
  });

  it('an ht:read token cannot call a write tool, and nothing is written', async () => {
    const res = await rpc(tokenFor('alice-sub', 'ht:read'), 'tools/call', { name: 'set_income_year', arguments: { year: 2031, netActual: 1 } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ error: { code: RPC.INSUFFICIENT_SCOPE } });
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/income-years/2031')).status).toBe(404);
  });

  it('an ht:write token writes, with or without ht:read', async () => {
    for (const [scope, year] of [['ht:write ht:money', 2032], ['ht:read ht:write ht:money', 2033]] as const) {
      const set = await callTool(tokenFor('alice-sub', scope), 'set_income_year', { year, netActual: 7 });
      expect(set.isError, `${scope}: ${JSON.stringify(set.content)}`).toBe(false);
      expect((await apiRequest(app, alice.cookie, 'GET', `/api/income-years/${year}`)).body).toMatchObject({ netActual: 7 });
    }
  });

  it('an IdP account that never signed in here gets account_required, and no account is created', async () => {
    const token = tokenFor('stranger-sub');
    expect((await rpc(token, 'tools/list')).status).toBe(200);
    const result = await callTool(token, 'get_profile_summary');
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]?.text ?? '{}')).toEqual({ error: ACCOUNT_REQUIRED });
    expect(ACCOUNT_REQUIRED.code).toBe('hanhtrinh_account_required');
    const prompt = await rpc(token, 'prompts/get', { name: 'skill-review' });
    expect(prompt.body).toMatchObject({ error: { code: RPC.ACCOUNT_REQUIRED } });
    expect(await app.handle.db.select({ id: accounts.id }).from(accounts).where(eq(accounts.sub, 'stranger-sub'))).toEqual([]);
  });
});

describe('personal tokens beside IdP tokens', () => {
  it('still read and write; an unknown one is 401 invalid_token', async () => {
    const { token } = await createToken(app.handle.db, alice.accountId, { name: 'laptop', scope: 'read_write', money: true }, new Date());
    const set = await callTool(token, 'set_income_year', { year: 2034, netActual: 9 });
    expect(set.isError, JSON.stringify(set.content)).toBe(false);
    const read = await callTool(token, 'compare_income_years', { yearA: 2034, yearB: 2034 });
    expect(read.structuredContent).toMatchObject({ yearA: { netActual: 9 } });
    const unknown = await rpc(`ht_${'A'.repeat(43)}`, 'ping');
    expect(unknown.status).toBe(401);
    expect(unknown.headers['www-authenticate']).toContain('error="invalid_token"');
  });
});
