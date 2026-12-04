/**
 * Security news end to end on PGlite with a stand-in IdP and Telegram: only a token with `ht:intel` may hand news over
 * and a token with only that scope can do nothing else, the server decides the band and keeps nothing below the
 * threshold, the text is sealed in the database, one account never sees another's news, hot news raises a banner and
 * one generic Telegram message, and the web reads, marks and removes it.
 */
import { intelItems, telegramLinks } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { FAKE_IDP_SECRET, startFakeIdp } from '../mcp/fake-idp';
import { RPC } from '../mcp/mcp-server';
import { startFakeTelegram } from '../reminders/fake-telegram';
import { apiRequest, startTestApp, type TestApp } from '../test-support';

const BOT = { token: `123456:${'a'.repeat(35)}`, username: 'hanhtrinh_test_bot', webhookSecret: 'w'.repeat(40), apiBaseUrl: '' };
const NOW = Date.now();

let idp: Awaited<ReturnType<typeof startFakeIdp>>;
let telegram: Awaited<ReturnType<typeof startFakeTelegram>>;
let app: TestApp;
let alice: { accountId: string; cookie: string };
let bob: { accountId: string; cookie: string };
let resource = '';

beforeAll(async () => {
  idp = await startFakeIdp();
  telegram = await startFakeTelegram();
  app = await startTestApp({ auth: loadConfig({ NODE_ENV: 'test', AUTH_ISSUER: idp.issuer, AUTH_CLIENT_SECRET: FAKE_IDP_SECRET }).auth, telegram: { ...BOT, apiBaseUrl: telegram.url } });
  resource = `${app.config.publicUrl}/mcp`;
  alice = await app.signIn('alice-sub');
  bob = await app.signIn('bob-sub');
  await app.handle.db.insert(telegramLinks).values({ accountId: alice.accountId, chatId: '777', linkedAt: new Date(), lostAt: null });
});
afterAll(async () => {
  await app.close();
  await telegram.close();
  await idp.close();
});
beforeEach(() => {
  telegram.sent.length = 0;
});

const token = (sub: string, scope: string): string => idp.accessToken(sub, resource, scope);
let nextId = 1;
const rpc = (bearer: string, method: string, params?: object) =>
  app.http().post('/mcp').set('Authorization', `Bearer ${bearer}`).set('Content-Type', 'application/json').send({ jsonrpc: '2.0', id: nextId++, method, ...(params ? { params } : {}) });
const add = (bearer: string, items: object[]) => rpc(bearer, 'tools/call', { name: 'add_intel_items', arguments: { items } });
const result = (body: unknown) => (body as { result: { isError: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] } }).result;

const item = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  category: 'trend',
  trust: 'unverified',
  score: 0.8,
  text: 'ARTEX is an AI framework that automates attacks from a phone.',
  cves: [],
  entities: ['ARTEX', 'Vapor Panda'],
  linkHosts: [],
  chatCount: 1,
  firstSeenAt: NOW,
  lastSeenAt: NOW,
  ...over,
});

describe('handing news over', () => {
  it('keeps what passed, decides the band itself and drops what is below the threshold', async () => {
    const t = token('alice-sub', 'ht:intel');
    const res = await add(t, [
      item('trend-0001', { score: 0.95 }),
      item('own-sourced', { category: 'own', trust: 'sourced', score: 0.95 }),
      item('own-unverified', { category: 'own', trust: 'unverified', score: 0.97 }),
      item('own-digest-1', { category: 'own', trust: 'sourced', score: 0.7 }),
      item('below-0001', { score: 0.59 }),
    ]);
    expect(res.status).toBe(200);
    expect(result(res.body).structuredContent).toEqual({ kept: 4, rejected: 1, hot: 1 });
    const rows = await app.handle.db.select().from(intelItems).where(eq(intelItems.accountId, alice.accountId));
    const band = Object.fromEntries(rows.map((r) => [r.itemKey, r.band]));
    expect(band).toEqual({ 'trend-0001': 'digest', 'own-sourced': 'hot', 'own-unverified': 'digest', 'own-digest-1': 'digest' });
  });

  it('seals the text in the database and sends the same key again as an update', async () => {
    const t = token('alice-sub', 'ht:intel');
    await add(t, [item('sealed-0001', { text: 'Visible only to the owner' })]);
    const [row] = await app.handle.db.select().from(intelItems).where(eq(intelItems.itemKey, 'sealed-0001'));
    expect(row?.text).not.toContain('Visible only');
    await add(t, [item('sealed-0001', { chatCount: 3, text: 'Visible only to the owner, updated' })]);
    const rows = await app.handle.db.select().from(intelItems).where(eq(intelItems.itemKey, 'sealed-0001'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.chatCount).toBe(3);
    const listed = (await apiRequest(app, alice.cookie, 'GET', '/api/intel')).body as { items: { text: string; chatCount: number; id: string }[] };
    expect(listed.items.find((i) => i.id === rows[0]?.id)).toMatchObject({ text: 'Visible only to the owner, updated', chatCount: 3 });
  });

  it('refuses an item with a field it does not know, and a batch over 20', async () => {
    const t = token('alice-sub', 'ht:intel');
    expect(result((await add(t, [{ ...item('strict-0001'), extra: 1 }])).body).isError).toBe(true);
    expect(result((await add(t, Array.from({ length: 21 }, (_, i) => item(`batch-${i}-0000`)))).body).isError).toBe(true);
  });
});

describe('scopes', () => {
  it('a token with only ht:intel hands news over and can call or list nothing else', async () => {
    const t = token('alice-sub', 'ht:intel');
    const list = (await rpc(t, 'tools/list')).body as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((x) => x.name)).toEqual(['add_intel_items']);
    expect((await rpc(t, 'tools/call', { name: 'get_profile_summary', arguments: {} })).body).toMatchObject({ error: { code: RPC.INSUFFICIENT_SCOPE } });
    expect((await rpc(t, 'prompts/get', { name: 'danh-gia-nang-luc' })).body).toMatchObject({ error: { code: RPC.INSUFFICIENT_SCOPE } });
  });

  it('a token without ht:intel cannot hand news over, even with ht:write', async () => {
    const res = await add(token('alice-sub', 'ht:read ht:write'), [item('noscope-0001')]);
    expect(result(res.body).isError).toBe(true);
    expect(JSON.parse(result(res.body).content[0]?.text ?? '{}')).toMatchObject({ error: { code: 'intel_scope_required' } });
  });

  it('ht:intel with ht:read keeps the read tools and the intelligence tool', async () => {
    const list = (await rpc(token('alice-sub', 'ht:read ht:intel'), 'tools/list')).body as { result: { tools: { name: string }[] } };
    const names = list.result.tools.map((x) => x.name);
    expect(names).toContain('add_intel_items');
    expect(names).toContain('get_profile_summary');
  });
});

describe('isolation', () => {
  it("one account never sees, reads or removes another's news", async () => {
    await add(token('alice-sub', 'ht:intel'), [item('private-0001', { text: 'Alice only' })]);
    const [row] = await app.handle.db.select().from(intelItems).where(eq(intelItems.itemKey, 'private-0001'));
    const bobList = (await apiRequest(app, bob.cookie, 'GET', '/api/intel')).body as { items: { id: string }[] };
    expect(bobList.items.some((i) => i.id === row?.id)).toBe(false);
    expect((await apiRequest(app, bob.cookie, 'POST', `/api/intel/${row?.id}/read`)).status).toBe(404);
    expect((await apiRequest(app, bob.cookie, 'DELETE', `/api/intel/${row?.id}`)).status).toBe(404);
    expect((await apiRequest(app, alice.cookie, 'DELETE', `/api/intel/${row?.id}`)).status).toBe(204);
  });

  it('needs a signed-in account', async () => {
    expect((await app.http().get('/api/intel')).status).toBe(401);
  });
});

describe('hot news', () => {
  it('raises a banner until read, and sends one generic Telegram message with a link and nothing of the news', async () => {
    const t = token('alice-sub', 'ht:intel');
    await add(t, [item('hot-secret-1', { category: 'own', trust: 'sourced', score: 0.96, text: 'Customer Zeta panel leaked', entities: ['Zeta'] })]);
    expect(telegram.sent).toHaveLength(1);
    const message = telegram.sent[0];
    expect(message?.chatId).toBe('777');
    expect(message?.text).not.toMatch(/Zeta|leak|panel/i);
    expect(message?.button?.url.endsWith('/intel')).toBe(true);
    // The same item sent again does not announce again.
    await add(t, [item('hot-secret-1', { category: 'own', trust: 'sourced', score: 0.96, chatCount: 2 })]);
    expect(telegram.sent).toHaveLength(1);

    const banners = (await apiRequest(app, alice.cookie, 'GET', '/api/banners')).body as { items: { id: string }[] };
    expect(banners.items.map((b) => b.id)).toContain('intel-hot');
    expect((await apiRequest(app, alice.cookie, 'POST', '/api/banners/intel-hot/dismiss')).status).toBeLessThan(300);
    const after = (await apiRequest(app, alice.cookie, 'GET', '/api/banners')).body as { items: { id: string }[] };
    expect(after.items.map((b) => b.id)).not.toContain('intel-hot');
    // The next hot item shows the banner again.
    await add(t, [item('hot-secret-2', { category: 'own', trust: 'sourced', score: 0.99 })]);
    const again = (await apiRequest(app, alice.cookie, 'GET', '/api/banners')).body as { items: { id: string }[] };
    expect(again.items.map((b) => b.id)).toContain('intel-hot');
  });

  it('sends nothing for digest news, and nothing to an account with no Telegram link', async () => {
    await add(token('alice-sub', 'ht:intel'), [item('digest-0001', { score: 0.7 })]);
    await add(token('bob-sub', 'ht:intel'), [item('bob-hot-0001', { category: 'own', trust: 'sourced', score: 0.99 })]);
    expect(telegram.sent).toHaveLength(0);
  });
});

describe('the web list', () => {
  it('filters by band and category and marks everything read', async () => {
    const hot = (await apiRequest(app, alice.cookie, 'GET', '/api/intel?band=hot')).body as { items: { band: string }[] };
    expect(hot.items.length).toBeGreaterThan(0);
    expect(hot.items.every((i) => i.band === 'hot')).toBe(true);
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/intel?band=nope')).status).toBe(400);
    expect((await apiRequest(app, alice.cookie, 'POST', '/api/intel/read')).status).toBe(204);
    const unread = (await apiRequest(app, alice.cookie, 'GET', '/api/intel?unread=1')).body as { items: unknown[] };
    expect(unread.items).toHaveLength(0);
  });
});
