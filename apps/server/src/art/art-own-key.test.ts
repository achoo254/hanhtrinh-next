/**
 * People the PC does not draw for: no PC job ever, their own key checked, sealed and never shown, the AI worker drawing
 * with it against the fake services (and failing with the right code), the key unusable by any other account, and
 * their own uploaded pictures on the timeline. The PC's account is "owner"; "bob" and "carol" are not.
 */
import { SecretCipher } from '@hanhtrinh/crypto';
import { artAiKeys, artJobs } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToken } from '../mcp/personal-tokens';
import { apiRequest, ORIGIN, startTestApp, type TestApp } from '../test-support';
import { runAiArtWorker } from './ai-art-worker';
import { FAKE_KEYS, FAKE_PICTURE, startFakeImageServer, type FakeImageServer } from './ai-image-fake-server';
import { openAiKey } from './ai-keys';
import { ArtFiles } from './art-files';

const AGENT_TOKEN = 'agent-'.padEnd(48, 'y');
const PNG = FAKE_PICTURE;

let fake: FakeImageServer;
let app: TestApp;
let files: ArtFiles;
let secrets: SecretCipher;
let owner: { accountId: string; cookie: string };
let bob: { accountId: string; cookie: string };
let carol: { accountId: string; cookie: string };
const pcAccounts = new Set<string>();
/** Everything the server logged during a test: a key must never be in it. */
let logged: string[] = [];

beforeAll(async () => {
  fake = await startFakeImageServer();
  app = await startTestApp({ agentToken: AGENT_TOKEN, artPcAccountIds: pcAccounts, aiImageApis: fake.apis });
  files = new ArtFiles(app.config.artDir);
  secrets = new SecretCipher(app.config.moneyKeys);
  owner = await app.signIn('owner');
  bob = await app.signIn('bob');
  carol = await app.signIn('carol');
  pcAccounts.add(owner.accountId);
});
afterAll(async () => {
  await app.close();
  await fake.close();
});
beforeEach(async () => {
  await app.handle.db.delete(artJobs);
  await app.handle.db.delete(artAiKeys);
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const key of Object.values(FAKE_KEYS)) for (const line of logged) expect(line).not.toContain(key);
});

const uploadPortrait = (cookie: string) => app.http().put('/api/art/portrait').set('Cookie', cookie).set('Origin', ORIGIN).set('Content-Type', 'image/png').send(PNG);
const saveKey = (cookie: string, provider: string, key: string) => apiRequest(app, cookie, 'PUT', '/api/art/ai-key', { provider, key });
const work = () => runAiArtWorker({ db: app.handle.db, files, secrets, apis: fake.apis });
const claimPc = () => app.http().post('/api/agent/claim').set('Authorization', `Bearer ${AGENT_TOKEN}`);

async function addPosition(cookie: string, title: string): Promise<string> {
  const res = await apiRequest(app, cookie, 'POST', '/api/positions', { title, company: 'Công ty B', startDate: '2021-05-01', endDate: null });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { id: string }).id;
}

interface Overview {
  engine: string;
  aiKey: { provider: string; last4: string } | null;
  quota: { imagesThisMonth: number };
  jobs: { id: string; engine: string; status: string; error: string | null; fileUrl: string | null; positionId: string | null; year: number | null }[];
}
const overviewOf = async (cookie: string): Promise<Overview> => (await apiRequest(app, cookie, 'GET', '/api/art')).body as Overview;

describe('who draws', () => {
  it('the PC only for its accounts; anyone else needs a key, never gets a pc job, and gets no clip', async () => {
    await uploadPortrait(owner.cookie);
    await uploadPortrait(bob.cookie);
    expect((await overviewOf(owner.cookie)).engine).toBe('pc');
    expect(await overviewOf(bob.cookie)).toMatchObject({ engine: 'none', aiKey: null });
    expect((await apiRequest(app, owner.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2022 })).body).toMatchObject({ engine: 'pc', status: 'pending' });
    const noKey = await apiRequest(app, bob.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2022 });
    expect(noKey.status).toBe(409);
    expect(noKey.body).toEqual({ error: 'ai-key-required' });

    expect((await saveKey(bob.cookie, 'openai', FAKE_KEYS.good)).status).toBe(200);
    expect((await apiRequest(app, bob.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2022 })).body).toMatchObject({ engine: 'openai' });
    const clip = await apiRequest(app, bob.cookie, 'POST', '/api/art/jobs', { kind: 'clip', year: 2022 });
    expect(clip.status).toBe(409);
    expect(clip.body).toEqual({ error: 'clip-pc-only' });
    const engines = await app.handle.db.select({ accountId: artJobs.accountId, engine: artJobs.engine }).from(artJobs);
    expect(engines.filter((row) => row.engine === 'pc').map((row) => row.accountId)).toEqual([owner.accountId]);
  });

  it('the PC agent claims only pc jobs of its accounts, and gives up a pc job of anyone else', async () => {
    await uploadPortrait(owner.cookie);
    await uploadPortrait(bob.cookie);
    await saveKey(bob.cookie, 'gemini', FAKE_KEYS.good);
    await apiRequest(app, bob.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2020 });
    // Queued for the PC before ART_PC_ACCOUNT_IDS left bob out.
    await app.handle.db.insert(artJobs).values({ accountId: bob.accountId, kind: 'image', year: 2019, status: 'pending', prompt: 'p', seed: 1, createdAt: new Date() });
    expect((await claimPc()).status).toBe(204);
    await apiRequest(app, owner.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2020 });
    const claimed = await claimPc();
    expect(claimed.status).toBe(200);
    expect((claimed.body as { job: { id: string } }).job.id).toBe((await overviewOf(owner.cookie)).jobs[0]?.id);
    const bobJobs = (await overviewOf(bob.cookie)).jobs;
    expect(bobJobs.find((j) => j.year === 2019)).toMatchObject({ engine: 'pc', status: 'failed', error: 'pc-not-allowed' });
    expect(bobJobs.find((j) => j.year === 2020)).toMatchObject({ engine: 'gemini', status: 'pending' });
  });
});

describe('the own key', () => {
  it('is checked with the service, stored sealed, and never shown back', async () => {
    const refused = await saveKey(bob.cookie, 'openai', FAKE_KEYS.bad);
    expect(refused.status).toBe(422);
    expect(refused.body).toEqual({ error: 'ai-key-invalid', provider: 'openai' });
    expect(JSON.stringify(refused.body)).not.toContain(FAKE_KEYS.bad.slice(-4));
    expect(await app.handle.db.select().from(artAiKeys)).toHaveLength(0);
    expect((await saveKey(bob.cookie, 'openai', 'short')).body).toEqual({ error: 'invalid-input', field: 'key' });

    const saved = await saveKey(bob.cookie, 'openai', FAKE_KEYS.good);
    expect(saved.body).toMatchObject({ aiKey: { provider: 'openai', last4: 'WXYZ' } });
    expect(JSON.stringify(saved.body)).not.toContain(FAKE_KEYS.good);
    const overview = await overviewOf(bob.cookie);
    expect(overview).toMatchObject({ engine: 'openai', aiKey: { provider: 'openai', last4: 'WXYZ' } });
    expect(JSON.stringify(overview)).not.toContain(FAKE_KEYS.good);
    const [row] = await app.handle.db.select().from(artAiKeys);
    expect(row?.keySealed.startsWith('s1.')).toBe(true);
    expect(row?.keySealed).not.toContain(FAKE_KEYS.good);

    expect((await apiRequest(app, bob.cookie, 'DELETE', '/api/art/ai-key')).status).toBe(204);
    expect(await overviewOf(bob.cookie)).toMatchObject({ engine: 'none', aiKey: null });
  });

  it('cannot be read or used by another account', async () => {
    await saveKey(bob.cookie, 'openai', FAKE_KEYS.good);
    expect(await overviewOf(carol.cookie)).toMatchObject({ engine: 'none', aiKey: null });
    expect((await apiRequest(app, carol.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2022 })).body).toEqual({ error: 'ai-key-required' });
    // Even bob's sealed key copied into carol's row does not open for her.
    const [row] = await app.handle.db.select().from(artAiKeys).where(eq(artAiKeys.accountId, bob.accountId));
    if (!row) throw new Error('no key row');
    await app.handle.db.insert(artAiKeys).values({ ...row, accountId: carol.accountId });
    expect(await openAiKey(app.handle.db, secrets, carol.accountId)).toBeNull();
    expect(await openAiKey(app.handle.db, secrets, bob.accountId)).toEqual({ provider: 'openai', key: FAKE_KEYS.good });
  });
});

describe('the AI worker', () => {
  it('draws with the key like the PC would, outside the PC quota', async () => {
    await uploadPortrait(bob.cookie);
    await saveKey(bob.cookie, 'gemini', FAKE_KEYS.good);
    const positionId = await addPosition(bob.cookie, 'Kế toán');
    const job = (await apiRequest(app, bob.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId })).body as { id: string };
    expect(await work()).toEqual({ done: 1, failed: 0 });
    const overview = await overviewOf(bob.cookie);
    expect(overview.jobs[0]).toMatchObject({ id: job.id, engine: 'gemini', status: 'done', fileUrl: `/api/art/files/${job.id}` });
    expect(overview.quota.imagesThisMonth).toBe(0);
    const file = await apiRequest(app, bob.cookie, 'GET', `/api/art/files/${job.id}`);
    expect(file.headers['content-type']).toBe('image/png');
    expect(fake.calls.at(-1)?.body).toMatchObject({ model: 'gemini-nano-banana-2.1' });
    expect(await work()).toEqual({ done: 0, failed: 0 });
  });

  it.each([
    [FAKE_KEYS.bad, 'ai-key-rejected'],
    [FAKE_KEYS.broke, 'ai-quota'],
    [FAKE_KEYS.prude, 'ai-refused'],
  ])('fails a job for good when the service answers with key %s: %s', async (key, code) => {
    await uploadPortrait(bob.cookie);
    await saveKey(bob.cookie, 'openai', FAKE_KEYS.good);
    // The key went bad after it was checked.
    const [row] = await app.handle.db.select().from(artAiKeys);
    if (!row) throw new Error('no key row');
    await app.handle.db.update(artAiKeys).set({ keySealed: secrets.encrypt(bob.accountId, { table: 'art_ai_keys', column: 'key_sealed' }, key) });
    await apiRequest(app, bob.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2021 });
    expect(await work()).toEqual({ done: 0, failed: 1 });
    expect((await overviewOf(bob.cookie)).jobs[0]).toMatchObject({ status: 'failed', error: code, attempts: 1 });
  });

  it('fails a waiting job whose key was deleted', async () => {
    await uploadPortrait(bob.cookie);
    await saveKey(bob.cookie, 'openai', FAKE_KEYS.good);
    await apiRequest(app, bob.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2021 });
    await apiRequest(app, bob.cookie, 'DELETE', '/api/art/ai-key');
    await work();
    expect((await overviewOf(bob.cookie)).jobs[0]).toMatchObject({ status: 'failed', error: 'ai-key-missing' });
  });
});

describe('uploading a picture', () => {
  const upload = (cookie: string, fields: Record<string, string>, bytes: Buffer = PNG) => {
    const req = app.http().post('/api/art/uploads').set('Cookie', cookie).set('Origin', ORIGIN);
    for (const [name, value] of Object.entries(fields)) void req.field(name, value);
    return req.attach('file', bytes, { filename: 'me.png', contentType: 'image/png' });
  };

  it('stores a done picture of a job or a year, replacing the older one, for anyone, without a key', async () => {
    const positionId = await addPosition(carol.cookie, 'Giáo viên');
    const first = await upload(carol.cookie, { positionId });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({ engine: 'upload', status: 'done', positionId, kind: 'image' });
    const second = await upload(carol.cookie, { positionId });
    const year = await upload(carol.cookie, { year: '2021' });
    expect(year.body).toMatchObject({ engine: 'upload', year: 2021, positionId: null });

    const overview = await overviewOf(carol.cookie);
    expect(overview.jobs.map((j) => j.id).sort()).toEqual([(second.body as { id: string }).id, (year.body as { id: string }).id].sort());
    expect(overview.quota.imagesThisMonth).toBe(0);
    const firstId = (first.body as { id: string }).id;
    expect((await apiRequest(app, carol.cookie, 'GET', `/api/art/files/${firstId}`)).status).toBe(404);
    const file = await apiRequest(app, carol.cookie, 'GET', `/api/art/files/${(second.body as { id: string }).id}`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
  });

  it('refuses a file that is not a picture, another account\'s job, and a form without a subject', async () => {
    const positionId = await addPosition(carol.cookie, 'Giáo viên');
    expect((await upload(carol.cookie, { positionId }, Buffer.from('%PDF-1.7 not a picture'))).status).toBe(415);
    expect((await upload(bob.cookie, { positionId })).body).toEqual({ error: 'position-not-found' });
    expect((await upload(carol.cookie, {})).status).toBe(400);
    const tooBig = await upload(carol.cookie, { positionId }, Buffer.concat([PNG, Buffer.alloc(8 * 1024 * 1024)]));
    expect(tooBig.status).toBe(413);
    expect(await app.handle.db.select().from(artJobs)).toHaveLength(0);
  });
});

describe('MCP', () => {
  async function tool(who: { accountId: string }, name: string, args: object): Promise<{ isError: boolean; text: string }> {
    const { token } = await createToken(app.handle.db, who.accountId, { name: `t-${name}-${Date.now()}`, scope: 'read_write' }, new Date());
    const res = await app.http().post('/mcp').set('Authorization', `Bearer ${token}`).send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    const body = res.body as { result?: { isError: boolean; content: { text: string }[] } };
    return { isError: body.result?.isError ?? true, text: body.result?.content[0]?.text ?? '' };
  }

  it('picks the engine per account, says whether a key is there without showing it, and deletes it', async () => {
    await uploadPortrait(bob.cookie);
    expect((await tool(bob, 'request_artwork', { kind: 'image', year: 2022 })).text).toContain('ai_key_required');
    expect((await tool(bob, 'get_artwork_status', {})).text).toContain('"engine":"none","hasKey":false');

    await saveKey(bob.cookie, 'openai', FAKE_KEYS.good);
    const status = await tool(bob, 'get_artwork_status', {});
    expect(status.text).toContain('"hasKey":true,"provider":"openai","last4":"WXYZ"');
    expect(status.text).not.toContain(FAKE_KEYS.good);
    const queued = await tool(bob, 'request_artwork', { kind: 'image', year: 2022 });
    expect(queued.text).toContain('"engine":"openai"');
    expect((await tool(bob, 'request_artwork', { kind: 'clip', year: 2022 })).text).toContain('clip_pc_only');

    await uploadPortrait(owner.cookie);
    expect((await tool(owner, 'request_artwork', { kind: 'image', year: 2022 })).text).toContain('"engine":"pc"');

    expect((await tool(bob, 'delete_ai_key', {})).text).toContain('"deleted":"ai_key"');
    expect(await app.handle.db.select().from(artAiKeys)).toHaveLength(0);
  });
});
