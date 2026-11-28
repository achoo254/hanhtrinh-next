/**
 * What keeps the career API standing when data or clients misbehave: an amount that cannot be decrypted spoils only
 * its own field, the database's own constraints answer as client errors, one account's writes are rate-limited, and
 * each kind of record is capped per account.
 */
import { randomUUID } from 'node:crypto';
import { certifications, incomeYears, journalEntries, positionAchievements, positions, salaryChanges, skills } from '@hanhtrinh/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { databaseErrorAsHttp } from '../database-errors';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { JOURNAL_RECORD_CAP, RECORD_CAP } from './career-context';
import { CAREER_WRITES_PER_MINUTE } from './career-routes';

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});
afterAll(async () => {
  await app.close();
});

async function created(cookie: string, path: string, body: object): Promise<string> {
  const res = await apiRequest(app, cookie, 'POST', path, body);
  expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
  return (res.body as { id: string }).id;
}

/** The error a database call fails with; fails the test when it succeeds. */
async function rejection(query: PromiseLike<unknown>): Promise<unknown> {
  try {
    await query;
  } catch (error) {
    return error;
  }
  throw new Error('expected the database to refuse');
}

const timestamps = () => ({ createdAt: new Date(), updatedAt: new Date() });

describe('an amount that cannot be decrypted', () => {
  it('reads as null with unreadable: true, the rest of the list still shows, the summary flags it, the log names no value', async () => {
    const { cookie, accountId } = await app.signIn('corrupt');
    expect((await apiRequest(app, cookie, 'PUT', '/api/income-years/2022', { grossActual: 111_111_111, netActual: 99 })).status).toBe(200);
    expect((await apiRequest(app, cookie, 'PUT', '/api/income-years/2023', { grossActual: 222 })).status).toBe(200);
    const good = await created(cookie, '/api/salary-changes', { effectiveOn: '2022-01-01', monthlySalary: 30_000_000, reason: 'joined' });
    const bad = await created(cookie, '/api/salary-changes', { effectiveOn: '2023-01-01', monthlySalary: 40_000_000, reason: 'raise' });

    const forged = 'v2.ephemeral.AAAA.BBBB.CCCC';
    await app.handle.db
      .update(incomeYears)
      .set({ grossActual: forged })
      .where(and(eq(incomeYears.accountId, accountId), eq(incomeYears.year, 2022)));
    await app.handle.db.update(salaryChanges).set({ monthlySalary: 'not a ciphertext' }).where(eq(salaryChanges.id, bad));

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const income = await apiRequest(app, cookie, 'GET', '/api/income-years');
      expect(income.status).toBe(200);
      const [year2022, year2023] = (income.body as { items: object[] }).items;
      expect(year2022).toMatchObject({ year: 2022, grossActual: null, netActual: 99, unreadable: true });
      expect(year2023).toMatchObject({ year: 2023, grossActual: 222 });
      expect(year2023).not.toHaveProperty('unreadable');

      const salaries = await apiRequest(app, cookie, 'GET', '/api/salary-changes');
      expect(salaries.status).toBe(200);
      expect(salaries.body).toMatchObject({ items: [{ id: good, monthlySalary: 30_000_000 }, { id: bad, monthlySalary: null, unreadable: true }] });
      expect((await apiRequest(app, cookie, 'GET', `/api/salary-changes/${bad}`)).body).toMatchObject({ monthlySalary: null, unreadable: true });

      const summary = await apiRequest(app, cookie, 'GET', '/api/summary');
      expect(summary.status).toBe(200);
      expect(summary.body).toMatchObject({
        incomeSeries: [{ year: 2022, actual: { gross: null, net: 99 }, unreadable: true }, { year: 2023, actual: { gross: 222 } }],
        salarySteps: [
          { id: good, monthlySalary: 30_000_000 },
          { id: bad, monthlySalary: null, unreadable: true },
        ],
      });
      const { incomeSeries, salarySteps } = summary.body as { incomeSeries: object[]; salarySteps: object[] };
      expect(incomeSeries[1]).not.toHaveProperty('unreadable');
      expect(salarySteps[0]).not.toHaveProperty('unreadable');

      const logged = warn.mock.calls.map((call) => call[1] as unknown);
      expect(logged).toContainEqual(expect.objectContaining({ table: 'income_years', column: 'gross_actual', row: '2022', kid: 'ephemeral' }));
      expect(logged).toContainEqual(expect.objectContaining({ table: 'salary_changes', column: 'monthly_salary', row: bad, kid: null }));
      const text = JSON.stringify(warn.mock.calls);
      for (const secret of ['AAAA', 'CCCC', 'not a ciphertext']) expect(text).not.toContain(secret);
    } finally {
      warn.mockRestore();
    }
  });
});

describe('database constraints', () => {
  it('refuse what the API refuses, and answer as 400 or 404 instead of 500', async () => {
    const { accountId } = await app.signIn('raw');
    const db = app.handle.db;
    const [own] = await db
      .insert(positions)
      .values({ accountId, company: 'C', title: 'T', startDate: '2020-01-01', ...timestamps() })
      .returning({ id: positions.id });
    if (!own) throw new Error('no position');

    const cases: [PromiseLike<unknown>, number, string, string | undefined][] = [
      [db.insert(skills).values({ accountId, name: 'S', level: 6, ...timestamps() }), 400, 'invalid-input', 'level'],
      [db.insert(skills).values({ accountId, name: 'S', level: 0, ...timestamps() }), 400, 'invalid-input', 'level'],
      [db.insert(positions).values({ accountId, company: 'C', title: 'T', startDate: '2020-01-01', endDate: '2019-01-01', ...timestamps() }), 400, 'invalid-input', 'endDate'],
      [db.insert(positionAchievements).values({ accountId, positionId: own.id, kind: 'trophy', title: 'X', ...timestamps() }), 400, 'invalid-input', 'kind'],
      [
        db.insert(salaryChanges).values({ id: randomUUID(), accountId, effectiveOn: '2020-01-01', monthlySalary: 'x', reason: 'luck', ...timestamps() }),
        400,
        'invalid-input',
        'reason',
      ],
      [db.insert(positionAchievements).values({ accountId, positionId: randomUUID(), kind: 'project', title: 'X', ...timestamps() }), 404, 'position-not-found', undefined],
    ];
    for (const [query, status, code, field] of cases) {
      const error = databaseErrorAsHttp(await rejection(query));
      expect(error, code).not.toBeNull();
      expect({ status: error?.status, code: error?.code, field: error?.extra.field }).toEqual({ status, code, field });
    }
    expect(databaseErrorAsHttp(new Error('boom'))).toBeNull();
  });

  it('accept dates and levels at the edges', async () => {
    const { cookie } = await app.signIn('edges');
    await created(cookie, '/api/positions', { company: 'Old', title: 'T', startDate: '1900-01-01', endDate: '2100-12-31' });
    await created(cookie, '/api/skills', { name: 'Low', level: 1 });
    await created(cookie, '/api/skills', { name: 'High', level: 5 });
  });
});

describe('writes of one account', () => {
  it(`answer 429 too-many-writes past ${CAREER_WRITES_PER_MINUTE} a minute; reads and other accounts go on`, async () => {
    const { cookie } = await app.signIn('busy');
    const { cookie: calm } = await app.signIn('calm');
    for (let i = 0; i < CAREER_WRITES_PER_MINUTE; i += 1) {
      expect((await apiRequest(app, cookie, 'DELETE', `/api/skills/${randomUUID()}`)).status).toBe(404);
    }
    const over = await apiRequest(app, cookie, 'POST', '/api/skills', { name: 'X', level: 1 });
    expect(over.status).toBe(429);
    expect(over.body).toEqual({ error: 'too-many-writes' });
    expect(over.headers['cache-control']).toBe('no-store');
    expect((await apiRequest(app, cookie, 'GET', '/api/skills')).status).toBe(200);
    expect((await apiRequest(app, calm, 'POST', '/api/skills', { name: 'X', level: 1 })).status).toBe(201);
  });
});

describe('records per account', () => {
  it(`are capped at ${RECORD_CAP} of a kind: 409 too-many-records, room again after a delete, other accounts unaffected`, async () => {
    const { cookie, accountId } = await app.signIn('hoarder');
    const { cookie: other } = await app.signIn('modest');
    await app.handle.db.insert(skills).values(Array.from({ length: RECORD_CAP }, (_, i) => ({ accountId, name: `S${i}`, level: 1, ...timestamps() })));
    await app.handle.db.insert(certifications).values(Array.from({ length: RECORD_CAP }, (_, i) => ({ accountId, name: `C${i}`, ...timestamps() })));
    const positionRows = await app.handle.db
      .insert(positions)
      .values(Array.from({ length: RECORD_CAP }, () => ({ accountId, company: 'C', title: 'T', startDate: '2020-01-01', ...timestamps() })))
      .returning({ id: positions.id });

    const full = { error: 'too-many-records', limit: RECORD_CAP };
    expect((await apiRequest(app, cookie, 'POST', '/api/skills', { name: 'One more', level: 1 })).body).toEqual(full);
    expect((await apiRequest(app, cookie, 'POST', '/api/certifications', { name: 'One more' })).body).toEqual(full);
    const position = await apiRequest(app, cookie, 'POST', '/api/positions', { company: 'C', title: 'T', startDate: '2020-01-01' });
    expect(position.status).toBe(409);
    expect(position.body).toEqual(full);

    const first = positionRows[0];
    if (!first) throw new Error('no position');
    await app.handle.db.delete(positions).where(eq(positions.id, first.id));
    await created(cookie, '/api/positions', { company: 'C', title: 'T', startDate: '2020-01-01' });
    await created(other, '/api/skills', { name: 'Mine', level: 2 });
  });

  it(`allow ${JOURNAL_RECORD_CAP} journal entries`, async () => {
    const { cookie, accountId } = await app.signIn('diarist');
    await app.handle.db
      .insert(journalEntries)
      .values(Array.from({ length: JOURNAL_RECORD_CAP }, () => ({ accountId, happenedOn: '2024-01-01', content: 'x', ...timestamps() })));
    const res = await apiRequest(app, cookie, 'POST', '/api/journal', { happenedOn: '2024-01-02', content: 'One more' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'too-many-records', limit: JOURNAL_RECORD_CAP });
  });
});
