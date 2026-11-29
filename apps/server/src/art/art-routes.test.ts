/**
 * The artwork queue end to end on PGlite with a temporary ART_DIR: portrait upload (type taken from the bytes), the
 * checks before a job is queued (portrait, quota, one waiting job per subject, clip needs a picture), the agent's
 * claim, signed input URL, result and failure, lease expiry and retries, the character reference and portrait
 * clean-up, isolation between accounts, and the file sweep.
 */
import { access } from 'node:fs/promises';
import { artJobs } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createToken } from '../mcp/personal-tokens';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { ArtFiles } from './art-files';
import { saigonMonthStart } from './art-quota';
import { ART_MAX_ATTEMPTS, LEASE_MS, MONTHLY_IMAGE_LIMIT } from './art-store';
import { sweepArtFiles } from './art-sweep';

const AGENT_TOKEN = 'agent-'.padEnd(48, 'x');
/** Smallest byte heads that pass the type sniffing, padded like a real file. */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(64, 3)]);

let app: TestApp;
let files: ArtFiles;
let alice: { accountId: string; cookie: string };
let bob: { accountId: string; cookie: string };

/** The accounts the PC draws for: alice (the owner here); bob is not one of them. */
const pcAccounts = new Set<string>();

beforeAll(async () => {
  app = await startTestApp({ agentToken: AGENT_TOKEN, artPcAccountIds: pcAccounts });
  files = new ArtFiles(app.config.artDir);
  alice = await app.signIn('alice');
  bob = await app.signIn('bob');
  pcAccounts.add(alice.accountId);
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await app.handle.db.delete(artJobs);
});

const exists = async (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

function uploadPortrait(cookie: string, bytes: Buffer, type = 'image/png') {
  return app.http().put('/api/art/portrait').set('Cookie', cookie).set('Origin', 'http://localhost:5337').set('Content-Type', type).send(bytes);
}

async function addPosition(cookie: string, title: string, startDate = '2024-03-01'): Promise<string> {
  const res = await apiRequest(app, cookie, 'POST', '/api/positions', { title, company: 'Công ty A', startDate, endDate: null });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { id: string }).id;
}

const agent = (path: string) => app.http().post(path).set('Authorization', `Bearer ${AGENT_TOKEN}`);

interface ClaimedJob {
  id: string;
  attempt: number;
  kind: string;
  workflow: string;
  prompt: string;
  inputUrl: string;
  width: number;
  height: number;
  frames: number | null;
}

async function claim(): Promise<ClaimedJob | null> {
  const res = await agent('/api/agent/claim');
  if (res.status === 204) return null;
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { job: ClaimedJob }).job;
}

/** The path and query of a signed input URL (it carries the public origin, not the test server's). */
const localPath = (url: string): string => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

describe('portrait', () => {
  it('takes a real image whatever the header says, refuses anything else, and can be kept or deleted', async () => {
    expect((await uploadPortrait(alice.cookie, Buffer.from('not an image'), 'image/png')).status).toBe(415);
    expect((await uploadPortrait(alice.cookie, JPEG, 'application/octet-stream')).status).toBe(204);
    const overview = await apiRequest(app, alice.cookie, 'GET', '/api/art');
    expect(overview.body).toMatchObject({ portrait: { present: true, keep: false }, hasReference: false, quota: { imageLimit: MONTHLY_IMAGE_LIMIT, clipLimit: 1 } });
    expect(await exists(files.portraitPath(alice.accountId))).toBe(true);

    expect((await apiRequest(app, alice.cookie, 'PATCH', '/api/art/portrait', { keep: true })).status).toBe(204);
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/art')).body).toMatchObject({ portrait: { keep: true } });

    expect((await apiRequest(app, alice.cookie, 'DELETE', '/api/art/portrait')).status).toBe(204);
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/art')).body).toMatchObject({ portrait: { present: false } });
    expect(await exists(files.portraitPath(alice.accountId))).toBe(false);
  });

  it('needs a session and the app origin', async () => {
    expect((await app.http().get('/api/art')).status).toBe(401);
    const crossSite = await app.http().put('/api/art/portrait').set('Cookie', alice.cookie).set('Origin', 'https://evil.example').set('Content-Type', 'image/png').send(PNG);
    expect(crossSite.status).toBe(403);
  });
});

describe('requesting a picture', () => {
  it('refuses without a portrait, then queues one job per subject', async () => {
    await apiRequest(app, alice.cookie, 'DELETE', '/api/art/portrait');
    const positionId = await addPosition(alice.cookie, 'Kỹ sư phần mềm');
    const noPortrait = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId });
    expect(noPortrait.status).toBe(409);
    expect(noPortrait.body).toEqual({ error: 'portrait-required' });

    await uploadPortrait(alice.cookie, PNG);
    const queued = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId });
    expect(queued.status, JSON.stringify(queued.body)).toBe(201);
    expect(queued.body).toMatchObject({ kind: 'image', positionId, status: 'pending', fileUrl: null });
    const again = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: 'art-job-pending' });
  });

  it('answers 404 for another account\'s job and a clip without a picture of the year', async () => {
    const bobPosition = await addPosition(bob.cookie, 'Thiết kế');
    await uploadPortrait(alice.cookie, PNG);
    const foreign = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId: bobPosition });
    expect(foreign.status).toBe(404);
    expect(foreign.body).toEqual({ error: 'position-not-found' });
    const clip = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'clip', year: 2019 });
    expect(clip.status).toBe(409);
    expect(clip.body).toEqual({ error: 'clip-needs-image' });
    expect((await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'clip', positionId: bobPosition })).status).toBe(400);
  });

  it("draws the scene the person's AI described, cleaned like a description; a clip takes no scene", async () => {
    await uploadPortrait(alice.cookie, PNG);
    const positionId = await addPosition(alice.cookie, 'Kiểm soát nội bộ');
    const scene = 'a large pharmaceutical warehouse of Công ty A with 12 tall shelves of medicine boxes; they stand in the aisle with a tablet';
    expect((await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId, scene })).status).toBe(201);
    const job = await claim();
    if (!job) throw new Error('nothing claimed');
    expect(job.prompt).toContain('Scene: a large pharmaceutical warehouse of with tall shelves of medicine boxes; they stand in the aisle with a tablet.');
    expect(job.prompt).toContain('working as Kiểm soát nội bộ');
    expect(job.prompt).not.toContain('Công ty A');
    expect(job.prompt).not.toMatch(/\d/);
    const clip = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'clip', year: 2024, scene });
    expect(clip.status).toBe(400);
    expect(clip.body).toEqual({ error: 'scene-only-for-pictures' });
    expect((await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId, scene: 'x'.repeat(401) })).status).toBe(400);
  });

  it('counts every PC drawing asked this month, redraws included; failed ones and other accounts do not count', async () => {
    await uploadPortrait(alice.cookie, PNG);
    const positionId = await addPosition(alice.cookie, 'Họa sĩ');
    for (let i = 0; i < 2; i += 1) {
      await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId });
      const job = await claim();
      if (!job) throw new Error('nothing claimed');
      await agent(`/api/agent/jobs/${job.id}/result?attempt=${job.attempt}`).set('Content-Type', 'image/png').send(PNG);
    }
    await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2015 });
    const failing = await claim();
    if (!failing) throw new Error('nothing claimed');
    await app.handle.db.update(artJobs).set({ status: 'failed' }).where(eq(artJobs.id, failing.id));
    // Another account's PC job (queued before the list narrowed) is not alice's.
    await app.handle.db.insert(artJobs).values({ accountId: bob.accountId, kind: 'image', year: 2015, status: 'done', prompt: 'p', seed: 1, createdAt: new Date() });

    const overview = (await apiRequest(app, alice.cookie, 'GET', '/api/art')).body as { quota: { imagesThisMonth: number }; jobs: { status: string }[] };
    expect(overview.quota.imagesThisMonth).toBe(2);
    // The replaced picture is not listed (its file is gone), only counted.
    expect(overview.jobs.map((j) => j.status).sort()).toEqual(['done', 'failed']);
    const rows = await app.handle.db.select({ status: artJobs.status }).from(artJobs).where(eq(artJobs.accountId, alice.accountId));
    expect(rows.map((r) => r.status).sort()).toEqual(['done', 'failed', 'replaced']);
  });

  it('stops at the monthly quota; failed jobs do not count', async () => {
    await uploadPortrait(alice.cookie, PNG);
    const now = new Date();
    const rows = Array.from({ length: MONTHLY_IMAGE_LIMIT }, (_, i) => ({
      accountId: alice.accountId,
      kind: 'image',
      year: 1980 + i,
      status: i === 0 ? 'failed' : 'done',
      prompt: 'p',
      seed: 1,
      createdAt: new Date(Math.max(saigonMonthStart(now).getTime(), now.getTime() - 1000)),
    }));
    await app.handle.db.insert(artJobs).values(rows);
    expect((await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2001 })).status).toBe(201);
    const over = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2002 });
    expect(over.status).toBe(429);
    expect(over.body).toEqual({ error: 'art-quota', limit: MONTHLY_IMAGE_LIMIT, resetAt: saigonMonthStart(now, 1).toISOString() });
  });
});

describe('the PC agent', () => {
  it('is off without a token and refuses a wrong one', async () => {
    const off = await startTestApp();
    try {
      expect((await off.http().post('/api/agent/claim').set('Authorization', `Bearer ${AGENT_TOKEN}`)).status).toBe(503);
    } finally {
      await off.close();
    }
    expect((await app.http().post('/api/agent/claim')).status).toBe(401);
    expect((await app.http().post('/api/agent/claim').set('Authorization', 'Bearer wrong')).status).toBe(401);
  });

  it('draws a picture: claim, signed input, result; the first picture becomes the reference and the portrait goes', async () => {
    await apiRequest(app, alice.cookie, 'PATCH', '/api/art/portrait', { keep: false });
    await uploadPortrait(alice.cookie, JPEG);
    const positionId = await addPosition(alice.cookie, 'Trưởng nhóm');
    const described = { industry: 'Dược phẩm', description: 'Điều phối kho dược của Công ty A, hotline 0912345678.' };
    expect((await apiRequest(app, alice.cookie, 'PATCH', `/api/positions/${positionId}`, described)).status).toBe(200);
    await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId });
    const job = await claim();
    if (!job) throw new Error('nothing claimed');
    expect(job).toMatchObject({ kind: 'image', workflow: 'klein-edit', width: 1024, height: 640, frames: null, attempt: 1 });
    expect(job.prompt).toContain('a typical workplace of the Dược phẩm field');
    expect(job.prompt).toContain('working as Trưởng nhóm');
    expect(job.prompt).toContain('Điều phối kho dược của, hotline,');
    expect(job.prompt).not.toContain('Công ty A');
    expect(job.prompt).not.toMatch(/\d/);
    expect(await claim()).toBeNull();

    const input = await app.http().get(localPath(job.inputUrl));
    expect(input.status).toBe(200);
    expect(input.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(input.body as Buffer, JPEG)).toBe(0);
    const tampered = localPath(job.inputUrl).replace(/sig=[^&]+/, 'sig=AAAA');
    expect((await app.http().get(tampered)).status).toBe(403);

    expect((await agent(`/api/agent/jobs/${job.id}/heartbeat?attempt=${job.attempt}`)).status).toBe(200);
    expect((await agent(`/api/agent/jobs/${job.id}/result?attempt=${job.attempt + 1}`).set('Content-Type', 'image/png').send(PNG)).status).toBe(409);
    expect((await agent(`/api/agent/jobs/${job.id}/result?attempt=${job.attempt}`).set('Content-Type', 'image/png').send(Buffer.from('nope'))).status).toBe(415);
    expect((await agent(`/api/agent/jobs/${job.id}/result?attempt=${job.attempt}`).set('Content-Type', 'image/png').send(PNG)).status).toBe(204);

    const overview = (await apiRequest(app, alice.cookie, 'GET', '/api/art')).body as { portrait: { present: boolean }; hasReference: boolean; jobs: { id: string; status: string; fileUrl: string | null }[] };
    expect(overview).toMatchObject({ portrait: { present: false }, hasReference: true });
    const done = overview.jobs.find((j) => j.id === job.id);
    expect(done).toMatchObject({ status: 'done', fileUrl: `/api/art/files/${job.id}` });
    expect(await exists(files.portraitPath(alice.accountId))).toBe(false);
    expect(await exists(files.referencePath(alice.accountId))).toBe(true);

    const picture = await apiRequest(app, alice.cookie, 'GET', `/api/art/files/${job.id}`);
    expect(picture.status).toBe(200);
    expect(picture.headers['content-type']).toBe('image/png');
    expect(picture.headers['cache-control']).toContain('private');
    expect((await apiRequest(app, bob.cookie, 'GET', `/api/art/files/${job.id}`)).status).toBe(404);

    // Without a portrait, the next picture is drawn from the reference; a clip of that year animates the picture.
    await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2024 });
    const next = await claim();
    if (!next) throw new Error('nothing claimed');
    expect(Buffer.compare((await app.http().get(localPath(next.inputUrl))).body as Buffer, PNG)).toBe(0);
    await agent(`/api/agent/jobs/${next.id}/fail?attempt=${next.attempt}`).send({ error: 'ComfyUI: out of memory' });

    const clip = await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'clip', year: 2024 });
    expect(clip.status, JSON.stringify(clip.body)).toBe(201);
  });

  it('a newer picture of the same subject replaces the old one, file included', async () => {
    await uploadPortrait(alice.cookie, PNG);
    const positionId = await addPosition(alice.cookie, 'Kiến trúc sư');
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', positionId });
      const job = await claim();
      if (!job) throw new Error('nothing claimed');
      await agent(`/api/agent/jobs/${job.id}/result?attempt=${job.attempt}`).set('Content-Type', 'image/png').send(PNG);
      ids.push(job.id);
    }
    const [first, second] = ids;
    if (!first || !second) throw new Error('two jobs expected');
    expect(await exists(files.resultPath(alice.accountId, first))).toBe(false);
    expect(await exists(files.resultPath(alice.accountId, second))).toBe(true);
    expect((await apiRequest(app, alice.cookie, 'GET', `/api/art/files/${first}`)).status).toBe(404);
  });

  it('a job whose lease ran out goes back to the queue, and fails after the last attempt', async () => {
    await uploadPortrait(alice.cookie, PNG);
    await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2020 });
    let last: ClaimedJob | null = null;
    for (let attempt = 1; attempt <= ART_MAX_ATTEMPTS; attempt += 1) {
      last = await claim();
      expect(last?.attempt).toBe(attempt);
      // The agent died: move the lease into the past instead of waiting LEASE_MS.
      await app.handle.db.update(artJobs).set({ leaseUntil: new Date(Date.now() - 1000) });
    }
    expect(await claim()).toBeNull();
    const [row] = await app.handle.db.select().from(artJobs);
    expect(row).toMatchObject({ status: 'failed', error: 'lease-expired', attempts: ART_MAX_ATTEMPTS });
    if (!last) throw new Error('nothing claimed');
    expect((await agent(`/api/agent/jobs/${last.id}/result?attempt=${last.attempt}`).set('Content-Type', 'image/png').send(PNG)).status).toBe(409);
    expect((await agent(`/api/agent/jobs/${last.id}/heartbeat?attempt=${last.attempt}`)).status).toBe(409);
    expect(LEASE_MS).toBe(15 * 60_000);
  });

  it('takes a clip as mp4', async () => {
    await uploadPortrait(alice.cookie, PNG);
    await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'image', year: 2023 });
    const picture = await claim();
    if (!picture) throw new Error('nothing claimed');
    await agent(`/api/agent/jobs/${picture.id}/result?attempt=${picture.attempt}`).set('Content-Type', 'image/png').send(PNG);
    await app.handle.db.delete(artJobs).where(eq(artJobs.kind, 'clip'));
    expect((await apiRequest(app, alice.cookie, 'POST', '/api/art/jobs', { kind: 'clip', year: 2023 })).status).toBe(201);
    const clip = await claim();
    if (!clip) throw new Error('nothing claimed');
    expect(clip).toMatchObject({ kind: 'clip', workflow: 'wan-i2v', width: 1152, height: 720, frames: 81 });
    expect((await agent(`/api/agent/jobs/${clip.id}/result?attempt=${clip.attempt}`).set('Content-Type', 'video/mp4').send(MP4)).status).toBe(204);
    const file = await apiRequest(app, alice.cookie, 'GET', `/api/art/files/${clip.id}`);
    expect(file.headers['content-type']).toBe('video/mp4');
  });
});

describe('MCP tools', () => {
  async function tool(scope: 'read' | 'read_write', name: string, args: object): Promise<{ isError: boolean; text: string }> {
    const { token } = await createToken(app.handle.db, alice.accountId, { name: `t-${name}-${scope}`, scope }, new Date());
    const res = await app.http().post('/mcp').set('Authorization', `Bearer ${token}`).send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    const body = res.body as { result?: { isError: boolean; content: { text: string }[] }; error?: { message: string } };
    if (body.error) return { isError: true, text: body.error.message };
    return { isError: body.result?.isError ?? true, text: body.result?.content[0]?.text ?? '' };
  }

  it('request_artwork queues a picture, says why it cannot, and needs a write token', async () => {
    await apiRequest(app, alice.cookie, 'DELETE', '/api/art/portrait');
    const missing = await tool('read_write', 'request_artwork', { kind: 'image', year: 2022 });
    expect(missing).toMatchObject({ isError: true });
    expect(missing.text).toContain('portrait_required');

    await uploadPortrait(alice.cookie, PNG);
    const queued = await tool('read_write', 'request_artwork', { kind: 'image', year: 2022 });
    expect(queued.isError, queued.text).toBe(false);
    expect(queued.text).toContain('"status":"pending"');
    expect((await tool('read_write', 'request_artwork', { kind: 'image', year: 2022 })).text).toContain('already_queued');
    expect((await tool('read', 'request_artwork', { kind: 'image', year: 2021 })).text).toContain('insufficient_scope');

    const status = await tool('read', 'get_artwork_status', {});
    expect(status.isError).toBe(false);
    expect(status.text).toContain('"imageLimit":20');
    expect(status.text).not.toContain('fileUrl');
  });
});

describe('file sweep', () => {
  it('removes folders of deleted accounts and results no row names', async () => {
    const gone = '00000000-0000-4000-8000-000000000001';
    await files.write(files.portraitPath(gone), PNG);
    const stray = '00000000-0000-4000-8000-000000000002';
    await files.write(files.resultPath(bob.accountId, stray), PNG);
    expect(await sweepArtFiles(app.handle.db, files)).toBeGreaterThanOrEqual(2);
    expect(await exists(files.portraitPath(gone))).toBe(false);
    expect(await exists(files.resultPath(bob.accountId, stray))).toBe(false);
  });
});
