/**
 * The public CV end to end: off until the person approves it and turns it on, each section only when switched on, and never income,
 * salary, goals or journal, whatever is switched on, in the JSON nor in the page's HTML. The whitelist is also checked
 * at the source: cv-content.ts, which reads the data, imports no career repository and reads none of the private tables.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { artJobs, certifications, positions, profiles, skills, type PositionTranslations, type SkillTranslations, type Translations } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ArtFiles } from '../art/art-files';
import { createToken } from '../mcp/personal-tokens';
import { apiRequest, approveCvOf, startTestApp, type TestApp } from '../test-support';
import { escapeHtml, injectHead } from './public-page';

/** The head of the built SPA, as Vite writes it (apps/web/dist/index.html). */
const INDEX_HTML = `<!doctype html>
<html lang="vi">
  <head>
    <script>(function(){})()</script>
    <title>App</title>
    <meta name="description" content="App description" />
    <meta property="og:title" content="App" />
    <meta property="og:description" content="App description" />
    <meta property="og:url" content="https://example.test/" />
  </head>
  <body><div id="root"></div></body>
</html>`;

/** Values that must never reach a public page; each is recorded below in a private table. */
const SECRET = { income: 987654321, salary: 45678901, goal: 'MUC-TIEU-BI-MAT', journal: 'NHAT-KY-BI-MAT', leaveReason: 'LY-DO-NGHI-BI-MAT' };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

let app: TestApp;
let webDir: string;
let owner: { accountId: string; cookie: string };
let other: { accountId: string; cookie: string };
let slug: string;
let positionId: string;
let pictureId: string;

beforeAll(async () => {
  webDir = await mkdtemp(path.join(tmpdir(), 'hanhtrinh-web-'));
  const webIndexHtml = path.join(webDir, 'index.html');
  await writeFile(webIndexHtml, INDEX_HTML);
  app = await startTestApp({ webIndexHtml });
  owner = await app.signIn('owner');
  other = await app.signIn('other');
  const write = async (method: 'POST' | 'PUT', url: string, body: object): Promise<Record<string, unknown>> => {
    const res = await apiRequest(app, owner.cookie, method, url, body);
    expect(res.status, `${url} ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body as Record<string, unknown>;
  };
  slug = String((await write('PUT', '/api/profile', { slug: 'lan-anh', displayName: 'Lan <Anh>', headline: 'Kỹ sư "backend"', bio: 'Thích làm hệ thống.', headlineTranslations: { en: 'Backend engineer' } })).slug);
  positionId = String((await write('POST', '/api/positions', { title: 'Kỹ sư phần mềm', company: 'Công ty A', startDate: '2021-03-01', endDate: null, description: 'Làm API thanh toán.', leaveReason: SECRET.leaveReason, cvShown: true })).id);
  await write('POST', `/api/positions/${positionId}/achievements`, { kind: 'project', title: 'Hệ thống thanh toán', achievedOn: '2022-06-01', cvShown: true });
  await write('POST', '/api/skills', { name: 'TypeScript', level: 4 });
  await write('POST', '/api/certifications', { name: 'AWS SAA', issuer: 'AWS', issuedOn: '2023-01-01' });
  await write('PUT', '/api/income-years/2024', { netActual: SECRET.income });
  await write('POST', '/api/salary-changes', { effectiveOn: '2024-01-01', monthlySalary: SECRET.salary, reason: 'raise' });
  await write('POST', '/api/goals', { horizon: 1, targetYear: 2027, title: SECRET.goal, kind: 'other' });
  await write('POST', '/api/journal', { happenedOn: '2024-05-01', content: SECRET.journal });
  // A drawn picture of the job, as the PC agent leaves it.
  const [job] = await app.handle.db
    .insert(artJobs)
    .values({ accountId: owner.accountId, kind: 'image', positionId, status: 'done', prompt: 'p', seed: 1, resultMime: 'image/png', createdAt: new Date(), finishedAt: new Date() })
    .returning({ id: artJobs.id });
  if (!job) throw new Error('no picture');
  pictureId = job.id;
  const files = new ArtFiles(app.config.artDir);
  await files.write(files.resultPath(owner.accountId, pictureId), PNG);
});
afterAll(async () => {
  await app.close();
  await rm(webDir, { recursive: true, force: true });
});

const switches = (on: boolean) => ({ showBio: on, showPositions: on, showAchievements: on, showSkills: on, showCertifications: on, showArt: on });
const approve = () => approveCvOf(app, owner.accountId);
/** Sets the profile and approves the CV it makes; turned on only after that, as the server requires. */
async function setProfile(patch: object): Promise<void> {
  const { cvPublic, ...rest } = { cvPublic: undefined, ...patch };
  expect((await apiRequest(app, owner.cookie, 'PUT', '/api/profile', rest)).status).toBe(200);
  await approve();
  if (cvPublic !== undefined) expect((await apiRequest(app, owner.cookie, 'PUT', '/api/profile', { cvPublic })).status).toBe(200);
}

function expectNothingPrivate(text: string): void {
  for (const value of [String(SECRET.income), String(SECRET.salary), SECRET.goal, SECRET.journal, SECRET.leaveReason]) expect(text).not.toContain(value);
}

describe('the whitelist at the source', () => {
  it('cv-content.ts imports no career repository and reads none of the private tables', async () => {
    const source = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'cv-content.ts'), 'utf8');
    // An import may span lines; every one of them is counted.
    const imports = [...source.matchAll(/^import [\s\S]*? from '([^']+)';$/gm)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['@hanhtrinh/db', 'drizzle-orm', 'zod']);
    const dbNames =
      /^import \{([^}]+)\} from '@hanhtrinh\/db';$/m
        .exec(source)?.[1]
        ?.split(',')
        .map((n) => n.trim().replace(/^type /, ''))
        .filter((n) => n !== '') ?? [];
    expect(dbNames.sort()).toEqual([
      'ACHIEVEMENT_TRANSLATED_FIELDS',
      'CERTIFICATION_TRANSLATED_FIELDS',
      'CV_THEMES',
      'Db',
      'FieldTranslations',
      'POSITION_TRANSLATED_FIELDS',
      'SKILL_TRANSLATED_FIELDS',
      'TRANSLATION_LOCALES',
      'Translations',
      'artJobs',
      'certifications',
      'positionAchievements',
      'positions',
      'profiles',
      'readCvText',
      'readFieldTranslations',
      'readTranslations',
      'skills',
    ]);
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const name of ['incomeYears', 'salaryChanges', 'goals', 'milestones', 'journalEntries', 'leaveReason', 'cipher', 'estimated', 'assessments', 'recommendations']) expect(code).not.toContain(name);
  });
});

describe('GET /api/public/:slug and /@:slug', () => {
  it('answer 404 while the CV is off, like a slug nobody has, and ask not to be indexed', async () => {
    await setProfile({ cvPublic: false, ...switches(true) });
    for (const url of [`/api/public/${slug}`, '/api/public/nobody-here', `/api/public/${slug}/art/${pictureId}`]) expect((await app.http().get(url)).status, url).toBe(404);
    const page = await app.http().get(`/@${slug}`);
    expect(page.status).toBe(404);
    expect(page.headers['x-robots-tag']).toContain('noindex');
    expect(page.text).toContain('<div id="root">');
    expect(page.text).not.toContain('Lan');
  });

  it('with the CV on and every section off, show only the name', async () => {
    await setProfile({ cvPublic: true, ...switches(false) });
    const res = await app.http().get(`/api/public/${slug}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ slug, displayName: 'Lan <Anh>', theme: 'paper', indexable: false });
  });

  it('with every section on, show them all and still nothing private, in the JSON and in the page', async () => {
    await setProfile({ cvPublic: true, ...switches(true), cvTheme: 'ink' });
    const res = await app.http().get(`/api/public/${slug}`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('public');
    expect(res.body).toEqual({
      slug,
      displayName: 'Lan <Anh>',
      theme: 'ink',
      indexable: false,
      headline: 'Kỹ sư "backend"',
      bio: 'Thích làm hệ thống.',
      headlineTranslations: { en: 'Backend engineer' },
      bioTranslations: null,
      positions: [
        {
          title: 'Kỹ sư phần mềm',
          company: 'Công ty A',
          startDate: '2021-03-01',
          endDate: null,
          description: 'Làm API thanh toán.',
          translations: null,
          achievements: [{ kind: 'project', title: 'Hệ thống thanh toán', description: null, achievedOn: '2022-06-01', translations: null }],
          pictureUrl: `/api/public/${slug}/art/${pictureId}`,
        },
      ],
      skills: [{ name: 'TypeScript', level: 4, translations: null }],
      certifications: [{ name: 'AWS SAA', issuer: 'AWS', issuedOn: '2023-01-01', translations: null }],
      heroUrl: `/api/public/${slug}/art/${pictureId}`,
    });
    expectNothingPrivate(res.text);

    const page = await app.http().get(`/@${slug}`);
    expect(page.status).toBe(200);
    expectNothingPrivate(page.text);
    expect(page.text).toContain('<title>Lan &lt;Anh&gt; · ');
    expect(page.text).toContain('<meta property="og:description" content="Kỹ sư &quot;backend&quot;" />');
    expect(page.text).toContain(`<meta property="og:image" content="${app.config.publicUrl}/api/public/${slug}/art/${pictureId}" />`);
    expect(page.text).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(page.text).toContain('<script>(function(){})()</script>');

    const picture = await app.http().get(`/api/public/${slug}/art/${pictureId}`);
    expect(picture.status).toBe(200);
    expect(picture.headers['content-type']).toBe('image/png');
  });

  it('send the translations with the bio section only, and never a language other than en and zh-CN', async () => {
    await setProfile({ cvPublic: true, ...switches(false), showBio: true, bioTranslations: { en: 'Likes building systems.', 'zh-CN': '喜欢做系统。' } });
    // A value written past the API (by hand, or an older shape) still leaves only the known languages; the cast is
    // that bad value, which the column's type rightly refuses.
    await app.handle.db.update(profiles).set({ headlineTranslations: { en: 'Backend engineer', fr: 'Ingénieure' } as Translations }).where(eq(profiles.accountId, owner.accountId));
    await approve();
    const res = await app.http().get(`/api/public/${slug}`);
    expect(res.body).toMatchObject({ headlineTranslations: { en: 'Backend engineer' }, bioTranslations: { en: 'Likes building systems.', 'zh-CN': '喜欢做系统。' } });
    expect(res.text).not.toContain('Ingénieure');

    await setProfile({ showBio: false });
    const hidden = await app.http().get(`/api/public/${slug}`);
    for (const key of ['headline', 'bio', 'headlineTranslations', 'bioTranslations']) expect(hidden.body, key).not.toHaveProperty(key);
    expect(hidden.text).not.toContain('Likes building');
    // The page's title and description keep the original texts.
    await setProfile({ showBio: true });
    expect((await app.http().get(`/@${slug}`)).text).toContain('<meta property="og:description" content="Kỹ sư &quot;backend&quot;" />');
  });

  it('send each shown record with its translations, only the known languages and fields of its kind', async () => {
    await setProfile({ cvPublic: true, ...switches(false), showPositions: true, showAchievements: true, showCertifications: true });
    const write = (method: 'POST' | 'PATCH', url: string, body: object) => apiRequest(app, owner.cookie, method, url, body);
    const achievement = await write('POST', `/api/positions/${positionId}/achievements`, {
      kind: 'achievement',
      title: 'Giảm 30% chi phí',
      description: 'Giảm chi phí hạ tầng.',
      cvShown: true,
      translations: { en: { title: 'Cut costs by 30%' }, 'zh-CN': { description: '成本降低三成' } },
    });
    expect(achievement.status).toBe(201);
    expect((await write('PATCH', `/api/positions/${positionId}`, { translations: { en: { title: 'Software engineer', description: 'Built payment APIs.' } } })).status).toBe(200);
    // A value written past the API (by hand, or an older shape): only en / zh-CN and the job's own fields leave the
    // database; the cast is that bad value, which the column's type rightly refuses.
    await app.handle.db
      .update(positions)
      .set({ translations: { en: { title: 'Software engineer', leaveReason: 'Quit' }, fr: { title: 'Ingénieure' } } as PositionTranslations })
      .where(eq(positions.id, positionId));
    await app.handle.db.update(certifications).set({ translations: { 'zh-CN': { name: 'AWS 架构师', issuer: '  ' } } }).where(eq(certifications.accountId, owner.accountId));
    await approve();

    const res = await app.http().get(`/api/public/${slug}`);
    const body = res.body as { positions: { translations: unknown; achievements: { title: string; translations: unknown }[] }[]; certifications: { translations: unknown }[] };
    expect(body.positions[0]?.translations).toEqual({ en: { title: 'Software engineer' } });
    expect(body.positions[0]?.achievements.find((a) => a.title === 'Giảm 30% chi phí')?.translations).toEqual({
      en: { title: 'Cut costs by 30%' },
      'zh-CN': { description: '成本降低三成' },
    });
    expect(body.certifications[0]?.translations).toEqual({ 'zh-CN': { name: 'AWS 架构师' } });
    for (const text of ['Ingénieure', 'Quit']) expect(res.text).not.toContain(text);

    // A section switched off takes its translations with it.
    await setProfile({ showPositions: false, showCertifications: false });
    const hidden = await app.http().get(`/api/public/${slug}`);
    for (const text of ['Software engineer', 'Cut costs', 'AWS 架构师']) expect(hidden.text).not.toContain(text);

    // Back as the other tests expect it.
    await app.handle.db.update(positions).set({ translations: null }).where(eq(positions.id, positionId));
    await app.handle.db.update(certifications).set({ translations: null }).where(eq(certifications.accountId, owner.accountId));
    const added = achievement.body as { id: string };
    expect((await apiRequest(app, owner.cookie, 'DELETE', `/api/positions/${positionId}/achievements/${added.id}`)).status).toBe(204);
  });

  it('drop the translations of a text the owner cleared, so taking it off the CV takes it off in every language', async () => {
    await setProfile({ cvPublic: true, ...switches(false), showBio: true, showPositions: true, bio: null, bioTranslations: { en: 'Likes building systems.' } });
    const patch = { description: null, translations: { en: { title: 'Software engineer', description: 'Built payment APIs.' } } };
    expect((await apiRequest(app, owner.cookie, 'PATCH', `/api/positions/${positionId}`, patch)).status).toBe(200);
    await approve();

    const res = await app.http().get(`/api/public/${slug}`);
    expect(res.body).toMatchObject({ bioTranslations: null, positions: [{ description: null, translations: { en: { title: 'Software engineer' } } }] });
    for (const text of ['Likes building', 'Built payment']) expect(res.text).not.toContain(text);

    // Back as the other tests expect it.
    await setProfile({ bio: 'Thích làm hệ thống.', bioTranslations: null });
    await apiRequest(app, owner.cookie, 'PATCH', `/api/positions/${positionId}`, { description: 'Làm API thanh toán.', translations: null });
  });

  it('send each shown skill with the translations of its name, only the known languages', async () => {
    await setProfile({ cvPublic: true, ...switches(false), showSkills: true });
    // Written past the API: a foreign language, a field skills do not have and a blank text never leave the database;
    // the cast is that bad value, which the column's type rightly refuses.
    await app.handle.db
      .update(skills)
      .set({ translations: { en: { name: 'TypeScript (EN)', level: 'expert' }, 'zh-CN': { name: '  ' }, fr: { name: 'TypeScript FR' } } as SkillTranslations })
      .where(eq(skills.accountId, owner.accountId));
    await approve();
    const res = await app.http().get(`/api/public/${slug}`);
    expect((res.body as { skills: unknown[] }).skills).toEqual([{ name: 'TypeScript', level: 4, translations: { en: { name: 'TypeScript (EN)' } } }]);
    for (const text of ['TypeScript FR', 'expert']) expect(res.text).not.toContain(text);

    // The skills section switched off takes the translations with it.
    await setProfile({ showSkills: false });
    expect((await app.http().get(`/api/public/${slug}`)).text).not.toContain('TypeScript (EN)');
    await app.handle.db.update(skills).set({ translations: null }).where(eq(skills.accountId, owner.accountId));
  });

  it('leave out achievements and pictures when only jobs are on, and let search engines in on request', async () => {
    await setProfile({ cvPublic: true, ...switches(false), showPositions: true, cvIndexable: true });
    const res = await app.http().get(`/api/public/${slug}`);
    const [job] = (res.body as { positions: Record<string, unknown>[] }).positions;
    expect(job).not.toHaveProperty('achievements');
    expect(job).not.toHaveProperty('pictureUrl');
    expect(res.body).not.toHaveProperty('heroUrl');
    expect((await app.http().get(`/api/public/${slug}/art/${pictureId}`)).status).toBe(404);
    const page = await app.http().get(`/@${slug}`);
    expect(page.headers['x-robots-tag']).toBeUndefined();
    expect(page.text).not.toContain('noindex');
    expect(page.text).toContain('<meta property="og:description" content="Kỹ sư phần mềm · Công ty A" />');
  });

  it('serve only pictures of the CV\'s own account', async () => {
    await setProfile({ cvPublic: true, ...switches(true) });
    const [foreign] = await app.handle.db
      .insert(artJobs)
      .values({ accountId: other.accountId, kind: 'image', year: 2020, status: 'done', prompt: 'p', seed: 1, resultMime: 'image/png', createdAt: new Date() })
      .returning({ id: artJobs.id });
    expect((await app.http().get(`/api/public/${slug}/art/${foreign?.id ?? ''}`)).status).toBe(404);
  });

  it('get_public_cv_link gives the page and print links', async () => {
    const { token } = await createToken(app.handle.db, owner.accountId, { name: 'read', scope: 'read' }, new Date());
    const res = await app.http().post('/mcp').set('Authorization', `Bearer ${token}`).send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_public_cv_link', arguments: {} } });
    const text = (res.body as { result: { content: { text: string }[] } }).result.content[0]?.text ?? '';
    expect(JSON.parse(text)).toMatchObject({ enabled: true, approved: true, url: `${app.config.publicUrl}/@${slug}`, printUrl: `${app.config.publicUrl}/@${slug}?print=1` });
  });
});

describe('injectHead', () => {
  it('escapes every value and keeps the description when none is given', () => {
    const html = injectHead(INDEX_HTML, { title: '<b>x</b>', description: null, url: 'https://e.test/@a"b', image: null, indexable: true });
    expect(html).toContain('<title>&lt;b&gt;x&lt;/b&gt;</title>');
    expect(html).toContain('content="App description"');
    expect(html).toContain(`<link rel="canonical" href="${escapeHtml('https://e.test/@a"b')}" />`);
    expect(html).not.toContain('og:image');
  });
});
