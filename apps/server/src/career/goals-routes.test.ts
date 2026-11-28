/**
 * The roadmap API end to end on an in-memory database: goals of every kind with progress worked out from the
 * account's records, milestones, carrying a goal over to next year, and the plan of this year.
 */
import { randomUUID } from 'node:crypto';
import { goals, milestones } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { RECORD_CAP } from './career-context';
import { addDays, saigonToday } from './goal-progress';

let app: TestApp;
const today = saigonToday(new Date());
const thisYear = Number(today.slice(0, 4));

beforeAll(async () => {
  app = await startTestApp();
});
afterAll(async () => {
  await app.close();
});

interface GoalBody {
  id: string;
  targetYear: number;
  progress: number;
  achieved: boolean;
  canCarryOver: boolean;
  incomeThreshold: number | null;
  milestones: { id: string; status: string }[];
  carryOvers: { fromYear: number; toYear: number; reason: string }[];
}

async function createGoal(cookie: string, body: object): Promise<GoalBody> {
  const res = await apiRequest(app, cookie, 'POST', '/api/goals', body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as GoalBody;
}

const incomeGoal = { horizon: 1, targetYear: thisYear, kind: 'income', title: 'Net 400 triệu', incomeField: 'net', incomeThreshold: 400_000_000 };

describe('goals', () => {
  it('refuse a criterion that does not fit the kind, naming the field', async () => {
    const { cookie } = await app.signIn('goal-input');
    const cases: [object, string][] = [
      [{ ...incomeGoal, incomeThreshold: undefined }, 'incomeThreshold'],
      [{ ...incomeGoal, incomeThreshold: 0 }, 'incomeThreshold'],
      [{ ...incomeGoal, positionTitle: 'Lead' }, ''],
      [{ ...incomeGoal, horizon: 2 }, 'horizon'],
      [{ horizon: 3, targetYear: thisYear, kind: 'skill', title: 'Rust', skillName: 'Rust', skillLevel: 6 }, 'skillLevel'],
      [{ horizon: 3, targetYear: thisYear, kind: 'unknown', title: 'x' }, 'kind'],
    ];
    for (const [body, field] of cases) {
      const res = await apiRequest(app, cookie, 'POST', '/api/goals', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((res.body as { error: string }).error).toBe('invalid-input');
      if (field !== '') expect(res.body).toMatchObject({ field });
    }
  });

  it('keep an income threshold encrypted and reach the goal when the income recorded meets it', async () => {
    const { cookie } = await app.signIn('goal-income');
    const created = await createGoal(cookie, incomeGoal);
    expect(created).toMatchObject({ kind: 'income', incomeThreshold: 400_000_000, progress: 0, achieved: false, canCarryOver: true });

    const [row] = await app.handle.db.select({ threshold: goals.incomeThreshold }).from(goals).where(eq(goals.id, created.id));
    expect(row?.threshold).toMatch(/^v2\./);
    expect(row?.threshold).not.toContain('400000000');

    expect((await apiRequest(app, cookie, 'PUT', `/api/income-years/${thisYear}`, { netActual: 100_000_000 })).status).toBe(200);
    expect((await apiRequest(app, cookie, 'GET', `/api/goals/${created.id}`)).body).toMatchObject({ progress: 0.25, achieved: false });

    expect((await apiRequest(app, cookie, 'PUT', `/api/income-years/${thisYear}`, { netActual: 450_000_000 })).status).toBe(200);
    expect((await apiRequest(app, cookie, 'GET', `/api/goals/${created.id}`)).body).toMatchObject({ progress: 1, achieved: true, canCarryOver: false });
  });

  it('measure position and skill goals on the jobs and skills recorded', async () => {
    const { cookie } = await app.signIn('goal-kinds');
    const lead = await createGoal(cookie, { horizon: 3, targetYear: thisYear + 2, kind: 'position', title: 'Lên lead', positionTitle: 'Tech Lead' });
    const rust = await createGoal(cookie, { horizon: 1, targetYear: thisYear, kind: 'skill', title: 'Rust', skillName: 'Rust', skillLevel: 4 });
    expect(lead).toMatchObject({ progress: 0, achieved: false, canCarryOver: false });
    expect(rust).toMatchObject({ progress: 0, achieved: false });

    expect((await apiRequest(app, cookie, 'POST', '/api/positions', { company: 'Acme', title: 'tech lead', startDate: `${thisYear}-03-01` })).status).toBe(201);
    expect((await apiRequest(app, cookie, 'POST', '/api/skills', { name: 'rust', level: 2 })).status).toBe(201);

    const list = (await apiRequest(app, cookie, 'GET', '/api/goals')).body as { items: GoalBody[] };
    expect(list.items.map((g) => [g.id, g.progress, g.achieved])).toEqual([
      [rust.id, 0.5, false],
      [lead.id, 1, true],
    ]);
  });

  it('change plain fields alone, or the criterion checked whole', async () => {
    const { cookie } = await app.signIn('goal-patch');
    const goal = await createGoal(cookie, incomeGoal);
    expect((await apiRequest(app, cookie, 'PATCH', `/api/goals/${goal.id}`, { title: 'Renamed', description: 'Why' })).body).toMatchObject({
      title: 'Renamed',
      description: 'Why',
      incomeThreshold: 400_000_000,
    });
    const toSkill = await apiRequest(app, cookie, 'PATCH', `/api/goals/${goal.id}`, { kind: 'skill' });
    expect(toSkill.status).toBe(400);
    expect(toSkill.body).toMatchObject({ error: 'invalid-input', field: 'skillName' });

    const moved = await apiRequest(app, cookie, 'PATCH', `/api/goals/${goal.id}`, { kind: 'position', positionTitle: 'CTO' });
    expect(moved.body).toMatchObject({ kind: 'position', positionTitle: 'CTO', incomeField: null, incomeThreshold: null });
    const [row] = await app.handle.db.select().from(goals).where(eq(goals.id, goal.id));
    expect(row).toMatchObject({ incomeField: null, incomeThreshold: null, positionTitle: 'CTO' });
  });

  it('with a threshold that cannot be decrypted read as unreadable, progress 0, and need a new threshold to change the criterion', async () => {
    const { cookie } = await app.signIn('goal-corrupt');
    const goal = await createGoal(cookie, incomeGoal);
    await app.handle.db.update(goals).set({ incomeThreshold: 'not a ciphertext' }).where(eq(goals.id, goal.id));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect((await apiRequest(app, cookie, 'GET', `/api/goals/${goal.id}`)).body).toMatchObject({ incomeThreshold: null, unreadable: true, progress: 0 });
      expect((await apiRequest(app, cookie, 'PATCH', `/api/goals/${goal.id}`, { title: 'Still fine' })).status).toBe(200);
      expect((await apiRequest(app, cookie, 'PATCH', `/api/goals/${goal.id}`, { incomeField: 'gross' })).body).toMatchObject({ field: 'incomeThreshold' });
      const fixed = await apiRequest(app, cookie, 'PATCH', `/api/goals/${goal.id}`, { incomeThreshold: 500_000_000 });
      expect(fixed.body).toMatchObject({ incomeThreshold: 500_000_000 });
      expect(fixed.body).not.toHaveProperty('unreadable');
    } finally {
      warn.mockRestore();
    }
  });

  it(`are capped at ${RECORD_CAP} an account`, async () => {
    const { cookie, accountId } = await app.signIn('goal-cap');
    const now = new Date();
    await app.handle.db.insert(goals).values(
      Array.from({ length: RECORD_CAP }, () => ({
        id: randomUUID(),
        accountId,
        horizon: 1,
        targetYear: thisYear,
        kind: 'other',
        title: 'x',
        createdAt: now,
        updatedAt: now,
      })),
    );
    expect((await apiRequest(app, cookie, 'POST', '/api/goals', { horizon: 1, targetYear: thisYear, kind: 'other', title: 'One more' })).body).toEqual({
      error: 'too-many-records',
      limit: RECORD_CAP,
    });
  });
});

describe('milestones', () => {
  it('are added, changed and removed under their goal, and measure an "other" goal', async () => {
    const { cookie } = await app.signIn('milestones');
    const goal = await createGoal(cookie, { horizon: 1, targetYear: thisYear, kind: 'other', title: 'Viết blog' });
    const path = `/api/goals/${goal.id}/milestones`;
    const first = await apiRequest(app, cookie, 'POST', path, { title: 'Bài 1', dueOn: today });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'todo', goalId: goal.id });
    const second = await apiRequest(app, cookie, 'POST', path, { title: 'Bài 2', dueOn: addDays(today, 1), status: 'done' });
    const firstId = (first.body as { id: string }).id;
    const secondId = (second.body as { id: string }).id;

    expect((await apiRequest(app, cookie, 'GET', `/api/goals/${goal.id}`)).body).toMatchObject({ progress: 0.5, achieved: false });
    expect((await apiRequest(app, cookie, 'PATCH', `${path}/${firstId}`, { status: 'dropped', note: 'Bỏ' })).body).toMatchObject({ status: 'dropped', note: 'Bỏ' });
    expect((await apiRequest(app, cookie, 'GET', `/api/goals/${goal.id}`)).body).toMatchObject({ progress: 1, achieved: true });
    expect((await apiRequest(app, cookie, 'PATCH', `${path}/${firstId}`, { status: 'later' })).body).toMatchObject({ error: 'invalid-input', field: 'status' });

    expect((await apiRequest(app, cookie, 'GET', path)).body).toMatchObject({ items: [{ id: firstId }, { id: secondId }] });
    expect((await apiRequest(app, cookie, 'DELETE', `${path}/${firstId}`)).status).toBe(204);
    expect((await apiRequest(app, cookie, 'DELETE', `${path}/${firstId}`)).status).toBe(404);

    expect((await apiRequest(app, cookie, 'DELETE', `/api/goals/${goal.id}`)).status).toBe(204);
    expect(await app.handle.db.select().from(milestones).where(eq(milestones.goalId, goal.id))).toEqual([]);
  });
});

describe('carry-over', () => {
  it('moves an unfinished goal of this year to the next, with its reason in the history', async () => {
    const { cookie } = await app.signIn('carry');
    const goal = await createGoal(cookie, { horizon: 1, targetYear: thisYear, kind: 'other', title: 'Học tiếng Nhật' });
    const path = `/api/goals/${goal.id}/carry-over`;
    expect((await apiRequest(app, cookie, 'POST', path, {})).body).toMatchObject({ error: 'invalid-input', field: 'reason' });
    expect((await apiRequest(app, cookie, 'POST', path, { reason: '   ' })).body).toMatchObject({ error: 'invalid-input', field: 'reason' });

    const moved = await apiRequest(app, cookie, 'POST', path, { reason: 'Bận dự án lớn' });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({
      targetYear: thisYear + 1,
      canCarryOver: false,
      carryOvers: [{ fromYear: thisYear, toYear: thisYear + 1, reason: 'Bận dự án lớn' }],
    });
    // Now due next year: not yet.
    expect((await apiRequest(app, cookie, 'POST', path, { reason: 'Again' })).body).toEqual({ error: 'goal-not-due' });
  });

  it('refuses a goal already reached', async () => {
    const { cookie } = await app.signIn('carry-reached');
    const goal = await createGoal(cookie, { horizon: 1, targetYear: thisYear - 1, kind: 'skill', title: 'Go', skillName: 'Go', skillLevel: 2 });
    expect(goal.canCarryOver).toBe(true);
    expect((await apiRequest(app, cookie, 'POST', '/api/skills', { name: 'Go', level: 3 })).status).toBe(201);
    const res = await apiRequest(app, cookie, 'POST', `/api/goals/${goal.id}/carry-over`, { reason: 'x' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'goal-achieved' });
  });
});

describe('the plan', () => {
  it("holds this year's goals and the milestones to do in the next 30 days, soonest first", async () => {
    const { cookie } = await app.signIn('plan');
    const now = await createGoal(cookie, { horizon: 1, targetYear: thisYear, kind: 'other', title: 'Năm nay' });
    const later = await createGoal(cookie, { horizon: 5, targetYear: thisYear + 4, kind: 'other', title: 'Sau này' });
    const add = async (goalId: string, title: string, dueOn: string, status = 'todo') =>
      expect((await apiRequest(app, cookie, 'POST', `/api/goals/${goalId}/milestones`, { title, dueOn, status })).status).toBe(201);
    await add(later.id, 'In 30 days', addDays(today, 30));
    await add(now.id, 'Today', today);
    await add(now.id, 'In 31 days', addDays(today, 31));
    await add(now.id, 'Yesterday', addDays(today, -1));
    await add(now.id, 'Done soon', addDays(today, 2), 'done');

    const plan = await apiRequest(app, cookie, 'GET', '/api/plan');
    expect(plan.status).toBe(200);
    expect(plan.headers['cache-control']).toBe('no-store');
    const body = plan.body as { today: string; year: number; thisYear: { id: string }[]; upcoming: { title: string; goalTitle: string }[]; goalCount: number };
    expect(body).toMatchObject({ today, year: thisYear, goalCount: 2 });
    expect(body.thisYear.map((g) => g.id)).toEqual([now.id]);
    expect(body.upcoming.map((m) => [m.title, m.goalTitle])).toEqual([
      ['Today', 'Năm nay'],
      ['In 30 days', 'Sau này'],
    ]);
  });
});
