/**
 * The money permission over MCP and the lifetime of personal tokens: a token made without "show amounts" is refused
 * every tool about amounts and sees income goals without theirs; a token past its expiry is a 401 like an unknown one.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saigonToday } from '../career/goal-progress';
import { apiRequest, ORIGIN, startTestApp, type TestApp } from '../test-support';
import { mcpTestClient, type McpTestClient } from './mcp-test-client';
import { createToken, DEFAULT_TOKEN_LIFETIME_DAYS, listTokens } from './personal-tokens';

const DAY_MS = 24 * 60 * 60 * 1000;
const thisYear = Number(saigonToday(new Date()).slice(0, 4));

let app: TestApp;
let mcp: McpTestClient;
let owner: { accountId: string; cookie: string };
let noMoney: string;

beforeAll(async () => {
  app = await startTestApp();
  mcp = mcpTestClient(app);
  owner = await app.signIn('money-owner');
  expect((await apiRequest(app, owner.cookie, 'PUT', `/api/income-years/${thisYear}`, { netActual: 123_456_789 })).status).toBe(200);
  const goal = { horizon: 1, targetYear: thisYear, kind: 'income', title: 'Mục tiêu thu nhập', incomeField: 'net', incomeThreshold: 987_654_321 };
  expect((await apiRequest(app, owner.cookie, 'POST', '/api/goals', goal)).status).toBe(201);
  noMoney = (await createToken(app.handle.db, owner.accountId, { name: 'no-money', scope: 'read_write' }, new Date())).token;
});

afterAll(async () => {
  await app.close();
});

describe('a token without the money permission', () => {
  it('is refused every tool about amounts, and nothing is written', async () => {
    const calls: [string, object][] = [
      ['get_profile_summary', { include_income: true }],
      ['compare_income_years', { yearA: thisYear, yearB: thisYear }],
      ['list_records', { kind: 'income_years' }],
      ['list_records', { kind: 'salary_changes' }],
      ['get_assessment_context', { include_income: true }],
      ['set_income_year', { year: thisYear - 1, netActual: 1 }],
      ['add_salary_change', { effectiveOn: '2024-01-01', monthlySalary: 1, reason: 'raise' }],
      ['upsert_goal', { horizon: 1, targetYear: thisYear, kind: 'income', title: 'x', incomeField: 'net', incomeThreshold: 1 }],
      ['delete_income_year', { year: thisYear }],
    ];
    for (const [name, args] of calls) expect((await mcp.fail(noMoney, name, args)).code, name).toBe('money_scope_required');
    expect((await apiRequest(app, owner.cookie, 'GET', `/api/income-years/${thisYear - 1}`)).status).toBe(404);
    expect((await apiRequest(app, owner.cookie, 'GET', `/api/income-years/${thisYear}`)).status).toBe(200);
  });

  it('sees goals and the plan with income goals stripped of their amount and progress', async () => {
    const plan = JSON.stringify(await mcp.ok(noMoney, 'get_plan_progress'));
    const goals = JSON.stringify(await mcp.ok(noMoney, 'list_records', { kind: 'goals' }));
    const summary = JSON.stringify(await mcp.ok(noMoney, 'get_profile_summary'));
    for (const text of [plan, goals, summary]) {
      expect(text).not.toContain('987654321');
      expect(text).not.toContain('123456789');
    }
    expect(plan).toContain('"amountsHidden":true');
    expect(plan).not.toContain('"currency"');
  });

  it('cannot change or delete salary changes, nor change the kind of or delete an income goal', async () => {
    const step = await apiRequest(app, owner.cookie, 'POST', '/api/salary-changes', { effectiveOn: '2024-03-01', monthlySalary: 45_000_000, reason: 'raise' });
    expect(step.status).toBe(201);
    const stepId = (step.body as { id: string }).id;
    expect((await mcp.fail(noMoney, 'update_salary_change', { id: stepId, reason: 'other' })).code).toBe('money_scope_required');
    expect((await mcp.fail(noMoney, 'delete_salary_change', { id: stepId })).code).toBe('money_scope_required');

    const goals = (await mcp.ok(noMoney, 'list_records', { kind: 'goals' })) as { items: { id: string; kind: string; amountsHidden?: boolean }[] };
    const income = goals.items.find((goal) => goal.kind === 'income');
    expect(income?.amountsHidden).toBe(true);
    const goalId = income?.id ?? '';
    expect((await mcp.fail(noMoney, 'upsert_goal', { id: goalId, kind: 'other' })).code).toBe('money_scope_required');
    expect((await mcp.fail(noMoney, 'upsert_goal', { id: goalId, incomeThreshold: 1 })).code).toBe('money_scope_required');
    expect((await mcp.fail(noMoney, 'delete_goal', { id: goalId })).code).toBe('money_scope_required');

    // A change that leaves the amount alone goes through, and its answer hides the amount.
    const renamed = JSON.stringify(await mcp.ok(noMoney, 'upsert_goal', { id: goalId, title: 'Mục tiêu thu nhập năm nay' }));
    expect(renamed).not.toContain('987654321');
    expect(renamed).toContain('"amountsHidden":true');
    expect((await apiRequest(app, owner.cookie, 'GET', `/api/goals/${goalId}`)).body).toMatchObject({ incomeThreshold: 987_654_321 });
  });

  it('is what a token with the permission is not: it reads the amounts', async () => {
    const money = await mcp.token(owner.accountId, 'read');
    expect(JSON.stringify(await mcp.ok(money, 'get_plan_progress'))).toContain('987654321');
    expect(await mcp.ok(money, 'compare_income_years', { yearA: thisYear, yearB: thisYear })).toMatchObject({ yearA: { netActual: 123_456_789 } });
  });
});

describe('token lifetime', () => {
  it('expires after 90 days by default, can be made for 30 or 365 days or forever, and stops working once past', async () => {
    const now = new Date();
    const { info } = await createToken(app.handle.db, owner.accountId, { name: 'default', scope: 'read' }, now);
    expect(info.expiresAt?.getTime()).toBe(now.getTime() + DEFAULT_TOKEN_LIFETIME_DAYS * DAY_MS);
    expect(info.money).toBe(false);
    const forever = await createToken(app.handle.db, owner.accountId, { name: 'forever', scope: 'read', lifetimeDays: null }, now);
    expect(forever.info.expiresAt).toBeNull();

    const old = await createToken(app.handle.db, owner.accountId, { name: 'old', scope: 'read', lifetimeDays: 30 }, new Date(now.getTime() - 31 * DAY_MS));
    const res = await app.http().post('/mcp').set('Authorization', `Bearer ${old.token}`).send({ jsonrpc: '2.0', id: 1, method: 'ping' });
    expect(res.status).toBe(401);
    expect((await listTokens(app.handle.db, owner.accountId)).map((t) => t.name)).not.toContain('old');
  });

  it('is chosen on the web with the money permission, which is off unless ticked', async () => {
    const post = (body: object) => app.http().post('/api/tokens').set('Cookie', owner.cookie).set('Origin', ORIGIN).send(body);
    const plain = await post({ name: 'web', scope: 'read' });
    expect(plain.status).toBe(201);
    expect(plain.body).toMatchObject({ info: { money: false } });
    const chosen = await post({ name: 'web-money', scope: 'read', money: true, lifetimeDays: 365 });
    expect(chosen.body).toMatchObject({ info: { money: true } });
    expect((await post({ name: 'bad', scope: 'read', lifetimeDays: 7 })).body).toMatchObject({ error: 'invalid-input', field: 'lifetimeDays' });
  });
});
