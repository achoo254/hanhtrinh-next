/**
 * Two accounts never see each other's career data: every route given another account's id answers 404 (the same as a
 * missing id, so ids reveal nothing), changes nothing, and lists only ever hold the caller's own records. Without a
 * session every route answers 401; every answer is `Cache-Control: no-store`.
 */
import { randomUUID } from 'node:crypto';
import { goalCarryOvers, milestones, positionAchievements, salaryChanges } from '@hanhtrinh/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { postgresError } from '../database-errors';
import { apiRequest, startTestApp, type ApiMethod, type TestApp } from '../test-support';

let app: TestApp;
let alice: string;
let bob: string;
let bobAccountId: string;
/** Ids of Alice's records, and of one salary change of Bob's. */
const ids = { position: '', achievement: '', salary: '', skill: '', certification: '', journal: '', goal: '', milestone: '', bobSalary: '', bobGoal: '' };

async function created(cookie: string, path: string, body: object): Promise<string> {
  const res = await apiRequest(app, cookie, 'POST', path, body);
  expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
  return (res.body as { id: string }).id;
}

beforeAll(async () => {
  app = await startTestApp();
  alice = (await app.signIn('alice')).cookie;
  ({ cookie: bob, accountId: bobAccountId } = await app.signIn('bob'));
  ids.position = await created(alice, '/api/positions', { company: 'Acme', title: 'Engineer', startDate: '2020-01-01' });
  ids.achievement = await created(alice, `/api/positions/${ids.position}/achievements`, { kind: 'project', title: 'Launch' });
  ids.salary = await created(alice, '/api/salary-changes', { effectiveOn: '2020-01-01', monthlySalary: 20_000_000, reason: 'joined', positionId: ids.position });
  ids.skill = await created(alice, '/api/skills', { name: 'TypeScript', level: 4 });
  ids.certification = await created(alice, '/api/certifications', { name: 'AWS SAA' });
  ids.journal = await created(alice, '/api/journal', { happenedOn: '2024-05-01', content: 'Praised by the team' });
  expect((await apiRequest(app, alice, 'PUT', '/api/income-years/2024', { grossActual: 300_000_000 })).status).toBe(200);
  ids.goal = await created(alice, '/api/goals', { horizon: 1, targetYear: 2024, kind: 'income', title: 'Net', incomeField: 'net', incomeThreshold: 777_000_000 });
  ids.milestone = await created(alice, `/api/goals/${ids.goal}/milestones`, { title: 'Ask for a raise', dueOn: '2024-06-01' });
  ids.bobGoal = await created(bob, '/api/goals', { horizon: 1, targetYear: 2024, kind: 'other', title: 'Bob' });
  ids.bobSalary = await created(bob, '/api/salary-changes', { effectiveOn: '2021-01-01', monthlySalary: 15_000_000, reason: 'joined' });
});
afterAll(async () => {
  await app.close();
});

/** Paths and bodies are templates: `{position}` stands for `ids.position`, and so on (the ids exist only once made). */
interface Case {
  readonly method: ApiMethod;
  readonly path: string;
  readonly body?: object;
}
const c = (method: ApiMethod, path: string, body?: object): Case => ({ method, path, body });
const resolve = (template: string): string => template.replace(/\{(\w+)\}/g, (_m, key: string) => ids[key as keyof typeof ids]);
const resolveBody = (body: object | undefined): object | undefined => (body === undefined ? undefined : (JSON.parse(resolve(JSON.stringify(body))) as object));

/** Every route that takes an id (or a body reference), aimed at Alice's records. */
const crossAccount: readonly Case[] = [
  c('GET', '/api/positions/{position}'),
  c('PATCH', '/api/positions/{position}', { title: 'Taken over' }),
  c('DELETE', '/api/positions/{position}'),
  c('GET', '/api/positions/{position}/achievements'),
  c('POST', '/api/positions/{position}/achievements', { kind: 'achievement', title: 'Planted' }),
  c('PATCH', '/api/positions/{position}/achievements/{achievement}', { title: 'Taken over' }),
  c('DELETE', '/api/positions/{position}/achievements/{achievement}'),
  c('GET', '/api/salary-changes/{salary}'),
  c('PATCH', '/api/salary-changes/{salary}', { monthlySalary: 1 }),
  c('DELETE', '/api/salary-changes/{salary}'),
  c('POST', '/api/salary-changes', { effectiveOn: '2022-01-01', monthlySalary: 1, reason: 'raise', positionId: '{position}' }),
  c('PATCH', '/api/salary-changes/{bobSalary}', { positionId: '{position}' }),
  c('GET', '/api/skills/{skill}'),
  c('PATCH', '/api/skills/{skill}', { level: 1 }),
  c('DELETE', '/api/skills/{skill}'),
  c('GET', '/api/certifications/{certification}'),
  c('PATCH', '/api/certifications/{certification}', { name: 'Taken over' }),
  c('DELETE', '/api/certifications/{certification}'),
  c('GET', '/api/journal/{journal}'),
  c('PATCH', '/api/journal/{journal}', { content: 'Taken over' }),
  c('DELETE', '/api/journal/{journal}'),
  c('GET', '/api/income-years/2024'),
  c('DELETE', '/api/income-years/2024'),
  c('GET', '/api/goals/{goal}'),
  c('PATCH', '/api/goals/{goal}', { title: 'Taken over' }),
  c('DELETE', '/api/goals/{goal}'),
  c('POST', '/api/goals/{goal}/carry-over', { reason: 'Taken over' }),
  c('GET', '/api/goals/{goal}/milestones'),
  c('POST', '/api/goals/{goal}/milestones', { title: 'Planted', dueOn: '2024-01-01' }),
  c('PATCH', '/api/goals/{goal}/milestones/{milestone}', { status: 'done' }),
  c('DELETE', '/api/goals/{goal}/milestones/{milestone}'),
  c('PATCH', '/api/goals/{bobGoal}/milestones/{milestone}', { status: 'done' }),
  c('DELETE', '/api/goals/{bobGoal}/milestones/{milestone}'),
];

const LISTS = ['/api/positions', '/api/salary-changes', '/api/skills', '/api/certifications', '/api/journal', '/api/income-years', '/api/summary', '/api/profile', '/api/goals', '/api/plan'];

describe("another account's records", () => {
  it.each(crossAccount)('$method $path answers 404 and no-store', async ({ method, path, body }) => {
    const res = await apiRequest(app, bob, method, resolve(path), resolveBody(body));
    expect(res.status).toBe(404);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('are left exactly as they were', async () => {
    const position = await apiRequest(app, alice, 'GET', `/api/positions/${ids.position}`);
    expect(position.body).toMatchObject({ title: 'Engineer', achievements: [{ id: ids.achievement, title: 'Launch' }] });
    expect((await apiRequest(app, alice, 'GET', `/api/salary-changes/${ids.salary}`)).body).toMatchObject({ monthlySalary: 20_000_000, positionId: ids.position });
    expect((await apiRequest(app, alice, 'GET', `/api/skills/${ids.skill}`)).body).toMatchObject({ level: 4 });
    expect((await apiRequest(app, alice, 'GET', `/api/certifications/${ids.certification}`)).body).toMatchObject({ name: 'AWS SAA' });
    expect((await apiRequest(app, alice, 'GET', `/api/journal/${ids.journal}`)).body).toMatchObject({ content: 'Praised by the team' });
    expect((await apiRequest(app, alice, 'GET', '/api/income-years/2024')).body).toMatchObject({ grossActual: 300_000_000 });
    expect((await apiRequest(app, alice, 'GET', `/api/goals/${ids.goal}`)).body).toMatchObject({
      title: 'Net',
      targetYear: 2024,
      incomeThreshold: 777_000_000,
      carryOvers: [],
      milestones: [{ id: ids.milestone, status: 'todo' }],
    });
    expect((await apiRequest(app, bob, 'GET', `/api/salary-changes/${ids.bobSalary}`)).body).toMatchObject({ positionId: null });
  });

  it('never appear in the lists of another account', async () => {
    const alicesIds = Object.entries(ids).filter(([key]) => !key.startsWith('bob')).map(([, id]) => id);
    for (const path of LISTS) {
      const res = await apiRequest(app, bob, 'GET', path);
      expect(res.status, path).toBe(200);
      const text = JSON.stringify(res.body);
      for (const id of alicesIds) expect(text, path).not.toContain(id);
      expect(text, path).not.toContain('300000000');
      expect(text, path).not.toContain('777000000');
    }
  });

  it('keep their year when another account writes the same year', async () => {
    expect((await apiRequest(app, bob, 'PUT', '/api/income-years/2024', { grossActual: 1 })).body).toMatchObject({ year: 2024, grossActual: 1 });
    expect((await apiRequest(app, alice, 'GET', '/api/income-years/2024')).body).toMatchObject({ grossActual: 300_000_000 });
    expect((await apiRequest(app, alice, 'GET', '/api/summary')).body).toMatchObject({ incomeSeries: [{ year: 2024, actual: { gross: 300_000_000 } }] });
  });
});

describe('the database itself', () => {
  it("refuses a row of one account that names another account's position or goal (composite foreign keys)", async () => {
    const now = { createdAt: new Date(), updatedAt: new Date() };
    const planted = [
      app.handle.db.insert(milestones).values({ accountId: bobAccountId, goalId: ids.goal, title: 'Planted', dueOn: '2024-01-01', status: 'todo', ...now }),
      app.handle.db.insert(goalCarryOvers).values({ accountId: bobAccountId, goalId: ids.goal, fromYear: 2024, toYear: 2025, reason: 'x', createdAt: now.createdAt }),
      app.handle.db.insert(positionAchievements).values({ accountId: bobAccountId, positionId: ids.position, kind: 'project', title: 'Planted', ...now }),
      app.handle.db
        .insert(salaryChanges)
        .values({ id: randomUUID(), accountId: bobAccountId, effectiveOn: '2022-01-01', monthlySalary: 'x', reason: 'raise', positionId: ids.position, ...now }),
    ];
    for (const query of planted) {
      const error = await query.then(
        () => null,
        (failure: unknown) => failure,
      );
      expect(postgresError(error)?.code).toBe('23503');
    }
  });
});

describe('without a session', () => {
  const all: readonly Case[] = [...crossAccount, ...LISTS.map((path) => c('GET', path)), c('PUT', '/api/profile', { headline: 'x' })];

  it.each(all)('$method $path answers 401 and no-store', async ({ method, path, body }) => {
    const res = await apiRequest(app, '', method, resolve(path), resolveBody(body));
    expect(res.status).toBe(401);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
