/**
 * The career API end to end on PGlite: each kind of record round-trips, input is checked, money is only ever stored
 * as ciphertext, the profile slug is made and guarded, the summary adds up, and deleting the account removes every
 * career row.
 */
import {
  accounts,
  certifications,
  deleteAccountData,
  incomeYears,
  journalEntries,
  positionAchievements,
  positions,
  profiles,
  salaryChanges,
  skills,
} from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiRequest, startTestApp, type TestApp } from '../test-support';

let app: TestApp;
let cookie: string;
let accountId: string;

beforeAll(async () => {
  app = await startTestApp();
  ({ cookie, accountId } = await app.signIn('owner'));
});
afterAll(async () => {
  await app.close();
});

describe('positions and achievements', () => {
  it('create, read, change and delete, achievements nested in their position', async () => {
    const made = await apiRequest(app, cookie, 'POST', '/api/positions', { company: ' Acme ', title: 'Engineer', startDate: '2019-03-01', description: '' });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ company: 'Acme', endDate: null, description: null, estimated: false, achievements: [] });
    expect(made.body).not.toHaveProperty('accountId');
    const id = (made.body as { id: string }).id;

    const achievement = await apiRequest(app, cookie, 'POST', `/api/positions/${id}/achievements`, { kind: 'achievement', title: 'Cut costs', achievedOn: '2020-06-01' });
    expect(achievement.status).toBe(201);
    const achievementId = (achievement.body as { id: string }).id;
    const patched = await apiRequest(app, cookie, 'PATCH', `/api/positions/${id}/achievements/${achievementId}`, { description: 'By 30%' });
    expect(patched.body).toMatchObject({ title: 'Cut costs', description: 'By 30%' });

    const changed = await apiRequest(app, cookie, 'PATCH', `/api/positions/${id}`, { endDate: '2022-12-31', estimated: true });
    expect(changed.body).toMatchObject({ company: 'Acme', endDate: '2022-12-31', estimated: true, achievements: [{ id: achievementId }] });
    expect((await apiRequest(app, cookie, 'GET', '/api/positions')).body).toMatchObject({ items: [{ id, achievements: [{ id: achievementId }] }] });

    expect((await apiRequest(app, cookie, 'DELETE', `/api/positions/${id}/achievements/${achievementId}`)).status).toBe(204);
    expect((await apiRequest(app, cookie, 'GET', `/api/positions/${id}/achievements`)).body).toEqual({ items: [] });
    expect((await apiRequest(app, cookie, 'DELETE', `/api/positions/${id}`)).status).toBe(204);
    expect((await apiRequest(app, cookie, 'GET', `/api/positions/${id}`)).status).toBe(404);
  });

  it('keeps an optional industry of at most 80 characters; another account cannot change it', async () => {
    const made = await apiRequest(app, cookie, 'POST', '/api/positions', { company: 'A', title: 'B', startDate: '2020-01-01', industry: ' An ninh mạng ' });
    expect(made.body).toMatchObject({ industry: 'An ninh mạng' });
    const id = (made.body as { id: string }).id;
    const plain = await apiRequest(app, cookie, 'POST', '/api/positions', { company: 'A', title: 'B', startDate: '2020-01-01' });
    expect(plain.body).toMatchObject({ industry: null });
    expect((await apiRequest(app, cookie, 'DELETE', `/api/positions/${(plain.body as { id: string }).id}`)).status).toBe(204);
    expect((await apiRequest(app, cookie, 'PATCH', `/api/positions/${id}`, { industry: 'x'.repeat(81) })).body).toEqual({ error: 'invalid-input', field: 'industry' });

    const other = await app.signIn('industry-other');
    expect((await apiRequest(app, other.cookie, 'PATCH', `/api/positions/${id}`, { industry: 'Taken' })).status).toBe(404);
    expect((await apiRequest(app, cookie, 'PATCH', `/api/positions/${id}`, { industry: '' })).body).toMatchObject({ industry: null });
    expect((await apiRequest(app, cookie, 'DELETE', `/api/positions/${id}`)).status).toBe(204);
  });

  it('refuses an end before the start, on create and on a change of either date', async () => {
    const bad = await apiRequest(app, cookie, 'POST', '/api/positions', { company: 'A', title: 'B', startDate: '2020-01-01', endDate: '2019-01-01' });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: 'invalid-input', field: 'endDate' });
    const made = await apiRequest(app, cookie, 'POST', '/api/positions', { company: 'A', title: 'B', startDate: '2020-01-01', endDate: '2021-01-01' });
    const id = (made.body as { id: string }).id;
    expect((await apiRequest(app, cookie, 'PATCH', `/api/positions/${id}`, { startDate: '2021-06-01' })).status).toBe(400);
    expect((await apiRequest(app, cookie, 'PATCH', `/api/positions/${id}`, { endDate: null })).body).toMatchObject({ endDate: null });
    await apiRequest(app, cookie, 'DELETE', `/api/positions/${id}`);
  });
});

describe('input checks', () => {
  it.each([
    ['missing field', '/api/skills', { name: 'Go' }, 'level'],
    ['level out of range', '/api/skills', { name: 'Go', level: 6 }, 'level'],
    ['unknown key', '/api/skills', { name: 'Go', level: 3, owner: 'x' }, ''],
    ['bad date', '/api/journal', { happenedOn: '2024-13-01', content: 'x' }, 'happenedOn'],
    ['date before 1900', '/api/journal', { happenedOn: '1899-12-31', content: 'x' }, 'happenedOn'],
    ['date after 2100', '/api/certifications', { name: 'C', issuedOn: '2101-01-01' }, 'issuedOn'],
    ['negative amount', '/api/salary-changes', { effectiveOn: '2024-01-01', monthlySalary: -1, reason: 'raise' }, 'monthlySalary'],
    ['fractional amount', '/api/salary-changes', { effectiveOn: '2024-01-01', monthlySalary: 1.5, reason: 'raise' }, 'monthlySalary'],
    ['unsafe amount', '/api/salary-changes', { effectiveOn: '2024-01-01', monthlySalary: Number.MAX_SAFE_INTEGER + 1, reason: 'raise' }, 'monthlySalary'],
    ['bad reason', '/api/salary-changes', { effectiveOn: '2024-01-01', monthlySalary: 1, reason: 'luck' }, 'reason'],
  ])('refuses %s', async (_name, path, body, field) => {
    const res = await apiRequest(app, cookie, 'POST', path, body);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'invalid-input', field });
  });

  it('answers 400 to malformed JSON and 404 to ids and years that cannot exist', async () => {
    const res = await apiRequest(app, cookie, 'POST', '/api/skills').set('Content-Type', 'application/json').send('{"name":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'invalid-json' });
    expect((await apiRequest(app, cookie, 'GET', '/api/skills/not-a-uuid')).status).toBe(404);
    expect((await apiRequest(app, cookie, 'GET', '/api/income-years/1800')).status).toBe(404);
    expect((await apiRequest(app, cookie, 'PUT', '/api/income-years/20x4', {})).status).toBe(404);
  });

  it('refuses a state change from another origin', async () => {
    const res = await app.http().post('/api/skills').set('Cookie', cookie).set('Origin', 'https://evil.example').send({ name: 'Go', level: 3 });
    expect(res.status).toBe(403);
  });
});

describe('records', () => {
  it('skills, certifications and journal entries round-trip', async () => {
    const skill = await apiRequest(app, cookie, 'POST', '/api/skills', { name: 'Rust', level: 2, startedYear: 2023 });
    expect(skill.body).toMatchObject({ name: 'Rust', level: 2, startedYear: 2023 });
    const skillId = (skill.body as { id: string }).id;
    expect((await apiRequest(app, cookie, 'PATCH', `/api/skills/${skillId}`, { level: 3 })).body).toMatchObject({ name: 'Rust', level: 3 });

    const cert = await apiRequest(app, cookie, 'POST', '/api/certifications', { name: 'CKA', issuer: 'CNCF', issuedOn: '2024-02-02' });
    expect(cert.body).toMatchObject({ name: 'CKA', issuer: 'CNCF', issuedOn: '2024-02-02' });

    const entry = await apiRequest(app, cookie, 'POST', '/api/journal', { happenedOn: '2024-04-04', content: 'Shipped v2', tags: ['ship', 'ship', ' team '] });
    expect(entry.body).toMatchObject({ content: 'Shipped v2', tags: ['ship', 'team'], showOnTimeline: true });
    const entryId = (entry.body as { id: string }).id;
    expect((await apiRequest(app, cookie, 'PATCH', `/api/journal/${entryId}`, { showOnTimeline: false })).body).toMatchObject({ content: 'Shipped v2', showOnTimeline: false });
    const note = await apiRequest(app, cookie, 'POST', '/api/journal', { happenedOn: '2024-04-05', content: 'Sources', showOnTimeline: false });
    expect(note.body).toMatchObject({ showOnTimeline: false });
    expect((await apiRequest(app, cookie, 'DELETE', `/api/journal/${(note.body as { id: string }).id}`)).status).toBe(204);
    expect((await apiRequest(app, cookie, 'GET', '/api/journal')).body).toMatchObject({ items: [{ id: entryId }] });

    for (const path of [`/api/skills/${skillId}`, `/api/certifications/${(cert.body as { id: string }).id}`, `/api/journal/${entryId}`]) {
      expect((await apiRequest(app, cookie, 'DELETE', path)).status).toBe(204);
      expect((await apiRequest(app, cookie, 'DELETE', path)).status).toBe(404);
    }
  });
});

describe('income and salary', () => {
  it('upserts a year: given amounts set, omitted ones kept, null clears', async () => {
    const first = await apiRequest(app, cookie, 'PUT', '/api/income-years/2023', { grossActual: 400_000_000, grossTarget: 450_000_000, estimated: true });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ year: 2023, grossActual: 400_000_000, grossTarget: 450_000_000, netActual: null, estimated: true });
    const second = await apiRequest(app, cookie, 'PUT', '/api/income-years/2023', { netActual: 350_000_000, grossTarget: null });
    expect(second.body).toMatchObject({ grossActual: 400_000_000, grossTarget: null, netActual: 350_000_000, estimated: true });
    expect((await apiRequest(app, cookie, 'GET', '/api/income-years')).body).toMatchObject({ items: [{ year: 2023, netActual: 350_000_000 }] });
    expect((await apiRequest(app, cookie, 'DELETE', '/api/income-years/2023')).status).toBe(204);
    expect((await apiRequest(app, cookie, 'GET', '/api/income-years/2023')).status).toBe(404);
  });

  it('stores no amount in clear: the raw rows hold only ciphertext', async () => {
    const position = await apiRequest(app, cookie, 'POST', '/api/positions', { company: 'Raw', title: 'Check', startDate: '2018-01-01' });
    const positionId = (position.body as { id: string }).id;
    await apiRequest(app, cookie, 'PUT', '/api/income-years/2021', { grossActual: 987_654_321, netTarget: 876_543_219, bonusActual: 0 });
    const salary = await apiRequest(app, cookie, 'POST', '/api/salary-changes', { effectiveOn: '2021-01-01', monthlySalary: 123_456_789, reason: 'joined', positionId });
    expect(salary.body).toMatchObject({ monthlySalary: 123_456_789, positionId });

    const rawIncome = await app.handle.db.select().from(incomeYears).where(eq(incomeYears.accountId, accountId));
    const rawSalary = await app.handle.db.select().from(salaryChanges).where(eq(salaryChanges.accountId, accountId));
    const raw = JSON.stringify([rawIncome, rawSalary]);
    for (const amount of ['987654321', '876543219', '123456789']) expect(raw).not.toContain(amount);
    expect(rawIncome[0]?.grossActual).toMatch(/^v2\.ephemeral\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(rawIncome[0]?.bonusActual).not.toBe('0');

    // A ciphertext copied into another column opens nowhere (the column is part of its associated data): that amount
    // reads as unreadable, the others still show.
    await app.handle.db.update(incomeYears).set({ netActual: rawIncome[0]?.grossActual ?? null }).where(eq(incomeYears.accountId, accountId));
    const moved = await apiRequest(app, cookie, 'GET', '/api/income-years/2021');
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ grossActual: 987_654_321, netActual: null, unreadable: true });
    await apiRequest(app, cookie, 'DELETE', '/api/income-years/2021');
    await apiRequest(app, cookie, 'DELETE', `/api/positions/${positionId}`);
    // The change outlives the job it named.
    expect((await apiRequest(app, cookie, 'GET', `/api/salary-changes/${(salary.body as { id: string }).id}`)).body).toMatchObject({ positionId: null, monthlySalary: 123_456_789 });
  });

  it('sums up for the dashboard: income actual against target per year, salary steps, skill count', async () => {
    const { cookie: own } = await app.signIn('summary');
    await apiRequest(app, own, 'PUT', '/api/income-years/2025', { grossActual: 500, grossTarget: 600, netActual: 400, sideActual: 50 });
    await apiRequest(app, own, 'PUT', '/api/income-years/2024', { grossActual: 300, estimated: true });
    await apiRequest(app, own, 'POST', '/api/salary-changes', { effectiveOn: '2025-01-01', monthlySalary: 40, reason: 'raise' });
    await apiRequest(app, own, 'POST', '/api/salary-changes', { effectiveOn: '2024-01-01', monthlySalary: 30, reason: 'joined' });
    await apiRequest(app, own, 'POST', '/api/skills', { name: 'SQL', level: 3 });

    const res = await apiRequest(app, own, 'GET', '/api/summary');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      incomeSeries: [
        { year: 2024, estimated: true, actual: { gross: 300, net: null, bonus: null, side: null }, target: { gross: null } },
        { year: 2025, estimated: false, actual: { gross: 500, net: 400, bonus: null, side: 50 }, target: { gross: 600, net: null } },
      ],
      salarySteps: [
        { effectiveOn: '2024-01-01', monthlySalary: 30, reason: 'joined' },
        { effectiveOn: '2025-01-01', monthlySalary: 40, reason: 'raise' },
      ],
      skillCount: 1,
    });
  });
});

describe('profile', () => {
  it('is made on first read with a slug from the account name without accents', async () => {
    const { cookie: own, accountId: id } = await app.signIn('dao');
    await app.handle.db.update(accounts).set({ name: 'Trần Thị Đào' }).where(eq(accounts.id, id));
    const res = await apiRequest(app, own, 'GET', '/api/profile');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ slug: 'tran-thi-dao', displayName: 'Trần Thị Đào', cvPublic: false, showPositions: false });

    // A second account of the same name gets the same base with a suffix.
    const { cookie: other, accountId: otherId } = await app.signIn('dao-2');
    await app.handle.db.update(accounts).set({ name: 'Tran Thi Dao' }).where(eq(accounts.id, otherId));
    expect((await apiRequest(app, other, 'GET', '/api/profile')).body).toMatchObject({ slug: expect.stringMatching(/^tran-thi-dao-[a-z0-9]{4}$/) });
  });

  it('changes fields, and guards the slug: format, reserved names, taken by another account', async () => {
    const { cookie: own } = await app.signIn('slugger');
    const changed = await apiRequest(app, own, 'PUT', '/api/profile', { slug: 'My-Name', headline: 'Backend engineer', cvIndexable: true });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ slug: 'my-name', headline: 'Backend engineer', cvIndexable: true });

    for (const slug of ['ab', 'a'.repeat(31), 'bad_slug', '-edge', 'two--hyphens']) {
      expect((await apiRequest(app, own, 'PUT', '/api/profile', { slug })).body, slug).toEqual({ error: 'invalid-input', field: 'slug' });
    }
    expect((await apiRequest(app, own, 'PUT', '/api/profile', { slug: 'admin' })).body).toEqual({ error: 'slug-reserved' });
    expect((await apiRequest(app, own, 'PUT', '/api/profile', { slug: 'tran-thi-dao' })).status).toBe(409);
    expect((await apiRequest(app, own, 'GET', '/api/profile')).body).toMatchObject({ slug: 'my-name', headline: 'Backend engineer' });
  });
});

describe('deleting the account', () => {
  it('removes every career row of it', async () => {
    const { cookie: own, accountId: id } = await app.signIn('leaver');
    const position = await apiRequest(app, own, 'POST', '/api/positions', { company: 'Gone', title: 'Soon', startDate: '2020-01-01' });
    const positionId = (position.body as { id: string }).id;
    await apiRequest(app, own, 'POST', `/api/positions/${positionId}/achievements`, { kind: 'project', title: 'P' });
    await apiRequest(app, own, 'PUT', '/api/income-years/2020', { grossActual: 1 });
    await apiRequest(app, own, 'POST', '/api/salary-changes', { effectiveOn: '2020-01-01', monthlySalary: 1, reason: 'joined', positionId });
    await apiRequest(app, own, 'POST', '/api/skills', { name: 'S', level: 1 });
    await apiRequest(app, own, 'POST', '/api/certifications', { name: 'C' });
    await apiRequest(app, own, 'POST', '/api/journal', { happenedOn: '2020-01-01', content: 'J' });
    await apiRequest(app, own, 'GET', '/api/profile');

    const tables = [profiles, positions, positionAchievements, incomeYears, salaryChanges, skills, certifications, journalEntries];
    const counts = async (): Promise<number[]> =>
      Promise.all(tables.map(async (table) => (await app.handle.db.select().from(table).where(eq(table.accountId, id))).length));
    expect(await counts()).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);

    expect(await deleteAccountData(app.handle.db, 'leaver')).toEqual({ accountId: id });
    expect(await counts()).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    // Other accounts keep theirs.
    expect((await apiRequest(app, cookie, 'GET', '/api/profile')).status).toBe(200);
  });
});
