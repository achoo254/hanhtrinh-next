/**
 * Approval of the public CV: nothing shows before it, only the approved wording after it, removals at once and for
 * good, and neither approving nor turning the CV on through MCP.
 */
import { cvReviews, positionAchievements, profiles } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createToken } from '../mcp/personal-tokens';
import { CV_REVIEWS_PER_MINUTE } from './cv-review-routes';
import { changeCv } from './cv-review';
import { apiRequest, approveCvOf, ORIGIN, startTestApp, type ApiMethod, type TestApp } from '../test-support';

interface Review {
  readonly version: string;
  readonly findings: readonly { readonly id: string; readonly level: string; readonly rule: string }[];
  readonly upToDate: boolean;
  readonly live: boolean;
  readonly approvedAt: string | null;
  readonly cv: object;
}

const SLUG = 'lan-anh';
let app: TestApp;
let owner: { accountId: string; cookie: string };
let jobId: string;
let projectPath: string;

const api = (method: ApiMethod, path: string, body?: object) => apiRequest(app, owner.cookie, method, path, body);
const ok = async (method: ApiMethod, path: string, body?: object): Promise<Record<string, unknown>> => {
  const res = await api(method, path, body);
  expect(res.status, `${method} ${path} ${res.text}`).toBeLessThan(300);
  return res.body as Record<string, unknown>;
};
const review = async (): Promise<Review> => (await api('GET', '/api/cv-review')).body as Review;
const approve = () => approveCvOf(app, owner.accountId);
const shown = async (): Promise<string> => {
  const res = await app.http().get(`/api/public/${SLUG}`);
  return res.status === 200 ? res.text : String(res.status);
};
async function mcp(method: string, params?: object) {
  const { token } = await createToken(app.handle.db, owner.accountId, { name: 'ai', scope: 'read_write' }, new Date());
  return app.http().post('/mcp').set('Authorization', `Bearer ${token}`).send({ jsonrpc: '2.0', id: 1, method, params });
}
const callTool = async (name: string, args: object): Promise<string> => (await mcp('tools/call', { name, arguments: args })).text;

beforeEach(async () => {
  app = await startTestApp();
  owner = await app.signIn('owner');
  await ok('PUT', '/api/profile', {
    slug: SLUG,
    displayName: 'Lan',
    bio: 'Bio gốc',
    bioTranslations: { en: 'Bio EN' },
    showBio: true,
    showPositions: true,
    showAchievements: true,
    showSkills: true,
  });
  jobId = String((await ok('POST', '/api/positions', { title: 'Vai trò một', company: 'Công ty', startDate: '2020-01-01', description: 'Mô tả việc', cvShown: true })).id);
  const path = `/api/positions/${jobId}/achievements`;
  projectPath = `${path}/${String((await ok('POST', path, { kind: 'project', title: 'Dự án một', cvShown: true })).id)}`;
  await ok('POST', '/api/skills', { name: 'Kỹ năng một', level: 3 });
});
afterEach(() => app.close());

const publish = async (): Promise<void> => {
  await approve();
  await ok('PUT', '/api/profile', { cvPublic: true });
};

describe('approval', () => {
  it('cannot be skipped: the CV does not turn on, and one already on without approval shows nothing', async () => {
    const refused = await api('PUT', '/api/profile', { cvPublic: true });
    expect([refused.status, refused.body]).toEqual([409, { error: 'cv-not-approved' }]);
    await publish();
    expect(await shown()).toContain('Dự án một');
    await app.handle.db.delete(cvReviews).where(eq(cvReviews.accountId, owner.accountId));
    expect(await shown()).toBe('404');
    expect((await app.http().get(`/@${SLUG}`)).text).not.toContain('Lan');
  });

  it('shows the approved wording until the new one is approved', async () => {
    await publish();
    expect(await review()).toMatchObject({ upToDate: true, live: true });
    await ok('PUT', '/api/profile', { bio: 'Bio mới', displayName: 'Tên mới', headline: 'Dòng mới' });
    await ok('PATCH', `/api/positions/${jobId}`, { title: 'Vai trò mới', translations: { en: { title: 'New role' } } });
    await ok('POST', '/api/skills', { name: 'Kỹ năng mới', level: 5 });
    const before = await shown();
    for (const text of ['Bio gốc', 'Vai trò một', 'Kỹ năng một']) expect(before).toContain(text);
    expect(before).not.toMatch(/mới|New role/);
    expect(await review()).toMatchObject({ upToDate: false, live: true });
    await approve();
    const after = await shown();
    for (const text of ['Bio mới', 'Vai trò mới', 'New role', 'Kỹ năng mới']) expect(after).toContain(text);
  });

  it('refuses a draft other than the one seen, a blocked one, and one with a finding left unconfirmed', async () => {
    const attempt = async (confirmAll: boolean, version?: string) => {
      const current = await review();
      const res = await api('POST', '/api/cv-review/approve', { version: version ?? current.version, confirmed: confirmAll ? current.findings.map((f) => f.id) : [] });
      return [res.status, (res.body as { error?: string }).error];
    };
    const seen = (await review()).version;
    await ok('PATCH', projectPath, { description: 'Viết bằng Redis' });
    expect(await attempt(true, seen)).toEqual([409, 'cv-changed']);
    expect(await attempt(false)).toEqual([409, 'cv-unconfirmed']);
    await ok('PUT', '/api/cv-review/banned-terms', { bannedTerms: ['du an mot'] });
    expect(await attempt(true)).toEqual([409, 'cv-blocked']);
    expect((await review()).approvedAt).toBeNull();
    await ok('PUT', '/api/cv-review/banned-terms', { bannedTerms: [] });
    expect((await attempt(true))[0]).toBe(200);
  });

  it('is withdrawn when the approved CV holds a term banned later', async () => {
    await publish();
    await ok('PUT', '/api/cv-review/banned-terms', { bannedTerms: ['từ khác'] });
    expect(await shown()).toContain('Dự án một');
    expect(await ok('PUT', '/api/cv-review/banned-terms', { bannedTerms: ['dự án một'] })).toMatchObject({ approvedAt: null, live: false });
    expect(await shown()).toBe('404');
  });

  it('covers one address: a new slug needs a new approval', async () => {
    await publish();
    await ok('PUT', '/api/profile', { slug: 'dia-chi-moi' });
    expect(await shown()).toBe('404');
    expect((await app.http().get('/api/public/dia-chi-moi')).status).toBe(404);
    expect((await review()).live).toBe(false);
    await approve();
    expect((await app.http().get('/api/public/dia-chi-moi')).status).toBe(200);
  });

  it.each(['web', 'MCP'])('is not restored by changing the slug back (%s)', async (by) => {
    await publish();
    await ok('PUT', '/api/profile', { slug: 'dia-chi-moi' });
    if (by === 'web') await ok('PUT', '/api/profile', { slug: SLUG });
    else expect(await callTool('update_profile', { slug: SLUG })).toContain(SLUG);
    expect(await shown()).toBe('404');
    expect(await review()).toMatchObject({ approved: false, live: false });
  });

  it('never turns on the switch an earlier release reads', async () => {
    await publish();
    const [row] = await app.handle.db.select().from(profiles).where(eq(profiles.accountId, owner.accountId));
    expect(row).toMatchObject({ cvPublic: true, unapprovedCvPublic: false });
  });

  it('is limited per minute, reads included', async () => {
    for (let n = 0; n < CV_REVIEWS_PER_MINUTE; n += 1) expect((await api('GET', '/api/cv-review')).status).toBe(200);
    expect((await api('GET', '/api/cv-review')).status).toBe(429);
  });

  it('needs the session and the web origin, and each account reviews only its own CV', async () => {
    expect((await app.http().get('/api/cv-review')).status).toBe(401);
    const { version } = await review();
    const body = { version, confirmed: [] };
    expect((await app.http().post('/api/cv-review/approve').set('Cookie', owner.cookie).send(body)).status).toBe(403);
    const { token } = await createToken(app.handle.db, owner.accountId, { name: 'ai', scope: 'read_write' }, new Date());
    expect((await app.http().post('/api/cv-review/approve').set('Origin', ORIGIN).set('Authorization', `Bearer ${token}`).send(body)).status).toBe(401);
    const other = await app.signIn('other');
    const theirs = await apiRequest(app, other.cookie, 'GET', '/api/cv-review');
    expect(theirs.status).toBe(200);
    expect(theirs.text).not.toContain('Dự án một');
    expect((await apiRequest(app, other.cookie, 'POST', '/api/cv-review/approve', body)).status).toBe(409);
  });
});

describe('what the CV shows of a job or project', () => {
  it('hides every item until it is picked, and a project with its hidden job', async () => {
    await ok('POST', '/api/positions', { title: 'Việc chưa chọn', company: 'B', startDate: '2021-01-01' });
    await ok('POST', `/api/positions/${jobId}/achievements`, { kind: 'project', title: 'Dự án chưa chọn' });
    expect(JSON.stringify((await review()).cv)).not.toContain('chưa chọn');
    await ok('PATCH', `/api/positions/${jobId}`, { cvShown: false });
    expect(JSON.stringify((await review()).cv)).not.toContain('Dự án một');
  });

  it('shows the CV text instead of the detailed one, in every language, and checks only what it shows', async () => {
    await ok('PATCH', projectPath, {
      description: 'Chi tiết riêng dùng Redis',
      translations: { en: { title: 'Private EN', description: 'Private detail' }, 'zh-CN': { title: '私密' } },
      cvText: { title: 'Dự án chung', translations: { en: { title: 'General project' } } },
    });
    await publish();
    const text = await shown();
    for (const visible of ['Dự án chung', 'General project']) expect(text).toContain(visible);
    expect(text).not.toMatch(/Dự án một|Chi tiết|Private|私密/);
    expect((await review()).findings).toEqual([]);
    expect(text).not.toContain('usesCvText');
    // Dropping the CV text takes the item off, and does not put the detailed one there.
    await ok('PATCH', projectPath, { cvText: null });
    expect(await shown()).not.toMatch(/Dự án chung|General project|Dự án một|Chi tiết|Private|私密/);
  });
});

describe('removals', () => {
  it('take effect at once, and putting the same thing back waits for approval', async () => {
    const job = `/api/positions/${jobId}`;
    const steps: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
      ['Dự án một', () => ok('PATCH', projectPath, { cvShown: false }), () => ok('PATCH', projectPath, { cvShown: true })],
      ['Vai trò một', () => ok('PATCH', job, { cvShown: false }), () => ok('PATCH', job, { cvShown: true })],
      ['Mô tả việc', () => ok('PATCH', job, { description: null }), () => ok('PATCH', job, { description: 'Mô tả việc' })],
      ['Bio EN', () => ok('PUT', '/api/profile', { bioTranslations: null }), () => ok('PUT', '/api/profile', { bioTranslations: { en: 'Bio EN' } })],
      ['Kỹ năng một', () => ok('PUT', '/api/profile', { showSkills: false }), () => ok('PUT', '/api/profile', { showSkills: true })],
      ['Dự án một', () => ok('PUT', '/api/profile', { showAchievements: false }), () => ok('PUT', '/api/profile', { showAchievements: true })],
    ];
    await publish();
    for (const [text, remove, restore] of steps) {
      expect(await shown(), text).toContain(text);
      await remove();
      expect(await shown(), `${text} removed`).not.toContain(text);
      await restore();
      expect(await shown(), `${text} restored`).not.toContain(text);
      await approve();
    }
    expect(await shown()).toContain('Dự án một');
  });

  it('leave nothing of a deleted item in the approved CV', async () => {
    await publish();
    await ok('PATCH', projectPath, { title: 'Đã đổi tên' });
    expect((await api('DELETE', projectPath)).status).toBe(204);
    expect(await shown()).not.toContain('Dự án một');
    const [row] = await app.handle.db.select().from(cvReviews).where(eq(cvReviews.accountId, owner.accountId));
    expect(JSON.stringify(row?.approved)).not.toContain('Dự án một');
  });

  it('never commit without the cut, nor the cut without them', async () => {
    await publish();
    const failing = changeCv({ db: app.handle.db, accountId: owner.accountId }, async ({ db }) => {
      await db.update(positionAchievements).set({ cvShown: false });
      throw new Error('stopped');
    });
    await expect(failing).rejects.toThrow('stopped');
    expect(await shown()).toContain('Dự án một');
    expect(await review()).toMatchObject({ upToDate: true });
  });

  it('turn the CV off without any approval', async () => {
    await publish();
    await ok('PUT', '/api/profile', { cvPublic: false });
    expect(await shown()).toBe('404');
  });
});

describe('MCP', () => {
  it('turns the CV off but never on, even once approved', async () => {
    await publish();
    await callTool('update_profile', { cvPublic: false });
    expect(await shown()).toBe('404');
    expect(await callTool('update_profile', { cvPublic: true })).toContain('invalid_arguments');
    expect(await shown()).toBe('404');
  });

  it('drafts without touching the public CV, and has no tool to approve', async () => {
    await publish();
    const id = projectPath.split('/').at(-1);
    expect(await callTool('update_achievement', { id, title: 'AI viết', cvText: { title: 'AI soạn' } })).toContain('AI soạn');
    expect(await callTool('upsert_position', { company: 'AI', title: 'AI thêm', startDate: '2022-01-01', cvShown: true })).toContain('AI thêm');
    expect(await shown()).not.toContain('AI ');
    expect(JSON.stringify((await review()).cv)).toContain('AI soạn');
    const tools = (await mcp('tools/list')).body as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.length).toBeGreaterThan(10);
    expect(tools.result.tools.filter((tool) => /approve|cv_review|banned/.test(tool.name))).toEqual([]);
  });
});
