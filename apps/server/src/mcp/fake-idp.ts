/**
 * A stand-in for auth.hoandat.com for the MCP tests: discovery, its JWKS, and access tokens signed with its key.
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

export const FAKE_IDP_SECRET = 's'.repeat(40);
const KID = 'fake-key-1';
const b64url = (value: Buffer | string): string => Buffer.from(value).toString('base64url');

export interface AccessTokenOptions {
  readonly claims?: Record<string, unknown>;
  readonly typ?: string;
  readonly how?: 'valid' | 'stranger';
}

/** A stand-in for auth.hoandat.com: discovery, its JWKS, and access tokens signed with its key. */
export async function startFakeIdp(): Promise<{ issuer: string; accessToken(sub: string, audience: string, scope: string, options?: AccessTokenOptions): string; close(): Promise<void> }> {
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
