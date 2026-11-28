/**
 * Personal tokens through the web API: made once (the token in no other answer, only its hash stored), listed without
 * secrets, capped, revoked for good, and never reachable by another account.
 */
import { personalTokens } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { hashToken, MAX_ACTIVE_TOKENS } from './personal-tokens';

let app: TestApp;
let alice: { accountId: string; cookie: string };
let bob: { accountId: string; cookie: string };

beforeAll(async () => {
  app = await startTestApp();
  alice = await app.signIn('alice');
  bob = await app.signIn('bob');
});
afterAll(async () => {
  await app.close();
});

interface Created {
  token: string;
  info: { id: string; name: string; scope: string; last4: string; lastUsedAt: string | null };
}

async function makeToken(cookie: string, name: string, scope = 'read'): Promise<Created> {
  const res = await apiRequest(app, cookie, 'POST', '/api/tokens', { name, scope });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Created;
}

describe('a personal token', () => {
  it('is shown once, stored only as a hash and listed without secrets', async () => {
    const made = await makeToken(alice.cookie, ' Laptop ', 'read_write');
    expect(made.token).toMatch(/^ht_[A-Za-z0-9_-]{43}$/);
    expect(made.info).toMatchObject({ name: 'Laptop', scope: 'read_write', last4: made.token.slice(-4), lastUsedAt: null });

    const [row] = await app.handle.db.select().from(personalTokens).where(eq(personalTokens.id, made.info.id));
    expect(row?.tokenHash).toBe(hashToken(made.token));
    expect(JSON.stringify(row)).not.toContain(made.token);

    const list = await apiRequest(app, alice.cookie, 'GET', '/api/tokens');
    expect(list.status).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(list.body)).not.toContain(made.token);
    expect(JSON.stringify(list.body)).not.toContain(hashToken(made.token));
    expect((list.body as { items: { id: string }[] }).items.map((i) => i.id)).toContain(made.info.id);
  });

  it('refuses a missing name, an unknown scope and unknown fields', async () => {
    for (const body of [{ scope: 'read' }, { name: 'x', scope: 'admin' }, { name: 'x', scope: 'read', extra: 1 }, { name: '   ', scope: 'read' }]) {
      const res = await apiRequest(app, alice.cookie, 'POST', '/api/tokens', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body).toMatchObject({ error: 'invalid-input' });
    }
  });

  it('is revoked for good and leaves the list', async () => {
    const made = await makeToken(alice.cookie, 'Old PC');
    expect((await apiRequest(app, alice.cookie, 'DELETE', `/api/tokens/${made.info.id}`)).status).toBe(204);
    expect((await apiRequest(app, alice.cookie, 'DELETE', `/api/tokens/${made.info.id}`)).status).toBe(404);
    const list = await apiRequest(app, alice.cookie, 'GET', '/api/tokens');
    expect((list.body as { items: { id: string }[] }).items.map((i) => i.id)).not.toContain(made.info.id);
  });

  it("of another account cannot be listed or revoked (404, unchanged)", async () => {
    const made = await makeToken(alice.cookie, 'Alice desktop');
    expect((await apiRequest(app, bob.cookie, 'DELETE', `/api/tokens/${made.info.id}`)).status).toBe(404);
    const bobs = await apiRequest(app, bob.cookie, 'GET', '/api/tokens');
    expect(JSON.stringify(bobs.body)).not.toContain(made.info.id);
    const [row] = await app.handle.db.select({ revokedAt: personalTokens.revokedAt }).from(personalTokens).where(eq(personalTokens.id, made.info.id));
    expect(row?.revokedAt).toBeNull();
  });

  it('answers 404 for an id that is not a uuid, 401 without a session, 403 from another origin', async () => {
    expect((await apiRequest(app, alice.cookie, 'DELETE', '/api/tokens/nope')).status).toBe(404);
    expect((await apiRequest(app, '', 'GET', '/api/tokens')).status).toBe(401);
    const foreign = await app.http().post('/api/tokens').set('Cookie', alice.cookie).set('Origin', 'https://evil.example').send({ name: 'x', scope: 'read' });
    expect(foreign.status).toBe(403);
  });
});

describe('the cap of live tokens', () => {
  it(`stops at ${MAX_ACTIVE_TOKENS} live tokens; revoking one makes room`, async () => {
    const carol = await app.signIn('carol');
    const ids: string[] = [];
    for (let i = 0; i < MAX_ACTIVE_TOKENS; i += 1) ids.push((await makeToken(carol.cookie, `t${i}`)).info.id);
    const over = await apiRequest(app, carol.cookie, 'POST', '/api/tokens', { name: 'one more', scope: 'read' });
    expect(over.status).toBe(409);
    expect(over.body).toEqual({ error: 'too-many-tokens', limit: MAX_ACTIVE_TOKENS });
    expect((await apiRequest(app, carol.cookie, 'DELETE', `/api/tokens/${ids[0] ?? ''}`)).status).toBe(204);
    await makeToken(carol.cookie, 'room again');
  });
});
