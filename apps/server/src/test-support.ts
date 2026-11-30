// Helpers for the server's tests: an app on a fresh in-memory database, and signed-in sessions made directly in the
// database (the IdP round trip has its own tests).
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openPglite, type DbHandle } from '@hanhtrinh/db';
import request from 'supertest';
import { createApp } from './app';
import { accountForSub, createSession, sessionCookieName } from './auth/session';
import { loadConfig, type ServerConfig } from './config';
import { approveCv, getReview } from './public/cv-review';

export const ORIGIN = 'http://localhost:5337';

export interface TestApp {
  readonly config: ServerConfig;
  readonly handle: DbHandle;
  /** A supertest agent against the app served on 127.0.0.1 (not the IPv6 wildcard supertest picks by default). */
  http(): request.Agent;
  /** A signed-in account: its id and the Cookie header of its session. */
  signIn(sub: string): Promise<{ accountId: string; cookie: string }>;
  close(): Promise<void>;
}

export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * A request as a signed-in account from the web app's origin (state-changing requests need it), with a JSON body
 * when one is given.
 */
export function apiRequest(app: TestApp, cookie: string, method: ApiMethod, path: string, body?: object): request.Test {
  const http = app.http();
  const start = (): request.Test => {
    switch (method) {
      case 'GET':
        return http.get(path);
      case 'POST':
        return http.post(path);
      case 'PUT':
        return http.put(path);
      case 'PATCH':
        return http.patch(path);
      case 'DELETE':
        return http.delete(path);
    }
  };
  const req = start().set('Cookie', cookie).set('Origin', ORIGIN);
  return body === undefined ? req : req.send(body);
}

/**
 * Approves the account's CV as it is now, confirming every finding that can be confirmed. Straight through the review
 * rather than its route, whose limit per minute a test file would reach (the route has its own tests).
 */
export async function approveCvOf(app: TestApp, accountId: string): Promise<void> {
  const { version, findings } = await getReview(app.handle.db, accountId);
  await approveCv(app.handle.db, accountId, { version, confirmed: findings.map((f) => f.id) }, new Date());
}

export async function startTestApp(overrides: Partial<ServerConfig> = {}): Promise<TestApp> {
  // Each test app keeps its portraits and pictures in a fresh temporary folder, removed on close.
  const artDir = await mkdtemp(path.join(tmpdir(), 'hanhtrinh-art-'));
  const config: ServerConfig = { ...loadConfig({ NODE_ENV: 'test' }), artDir, ...overrides };
  const handle = await openPglite();
  const server = createApp({ config, db: handle.db }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    config,
    handle,
    http: () => request.agent(`http://127.0.0.1:${port}`),
    async signIn(sub) {
      const now = new Date();
      const accountId = await accountForSub(handle.db, sub, now);
      const token = await createSession(handle.db, accountId, now);
      return { accountId, cookie: `${sessionCookieName(config)}=${token}` };
    },
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await handle.close();
      await rm(artDir, { recursive: true, force: true });
    },
  };
}
