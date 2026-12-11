/**
 * POST /mcp end to end on PGlite: bearer-only authentication with personal tokens (missing, unknown and revoked →
 * 401), the JSON-RPC methods, scope enforcement (a read token cannot write), isolation between accounts, the
 * per-token rate limit, and writes made by an agent read back through the same tools and the web API.
 */
import { personalTokens } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saigonToday } from '../career/goal-progress';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { MCP_CALLS_PER_MINUTE } from './mcp-routes';
import { RPC } from './mcp-server';
import { createToken, type TokenScope } from './personal-tokens';

let app: TestApp;
let alice: { accountId: string; cookie: string };
let bob: { accountId: string; cookie: string };
/** Tokens: Alice read+write, Alice read-only, Bob read+write. */
const tokens = { aliceWrite: '', aliceRead: '', bobWrite: '' };

async function tokenFor(accountId: string, scope: TokenScope): Promise<string> {
  return (await createToken(app.handle.db, accountId, { name: scope, scope, money: true }, new Date())).token;
}

beforeAll(async () => {
  app = await startTestApp();
  alice = await app.signIn('alice');
  bob = await app.signIn('bob');
  tokens.aliceWrite = await tokenFor(alice.accountId, 'read_write');
  tokens.aliceRead = await tokenFor(alice.accountId, 'read');
  tokens.bobWrite = await tokenFor(bob.accountId, 'read_write');
});
afterAll(async () => {
  await app.close();
});

let nextId = 1;
function rpc(token: string | null, method: string, params?: object) {
  const req = app.http().post('/mcp').set('Content-Type', 'application/json');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send({ jsonrpc: '2.0', id: nextId++, method, ...(params ? { params } : {}) });
}

interface ToolAnswer {
  isError: boolean;
  structuredContent?: Record<string, unknown>;
  content: { type: string; text: string }[];
}

/** tools/call answered as a tool result; fails the test on a protocol error. */
async function callTool(token: string, name: string, args: object = {}): Promise<ToolAnswer> {
  const res = await rpc(token, 'tools/call', { name, arguments: args });
  expect(res.status).toBe(200);
  expect(res.body, JSON.stringify(res.body)).toHaveProperty('result');
  return (res.body as { result: ToolAnswer }).result;
}

async function okTool(token: string, name: string, args: object = {}): Promise<Record<string, unknown>> {
  const result = await callTool(token, name, args);
  expect(result.isError, JSON.stringify(result.content)).toBe(false);
  return result.structuredContent ?? {};
}

describe('authentication', () => {
  it('answers 401 with a Bearer challenge without a token', async () => {
    const res = await rpc(null, 'ping');
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toMatch(/^Bearer /);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('answers 401 invalid_token for a malformed or unknown token', async () => {
    for (const token of ['nope', `ht_${'A'.repeat(43)}`]) {
      const res = await rpc(token, 'ping');
      expect(res.status).toBe(401);
      expect(res.headers['www-authenticate']).toContain('error="invalid_token"');
    }
  });

  it('ignores the session cookie and needs no Origin', async () => {
    const res = await app.http().post('/mcp').set('Cookie', alice.cookie).send({ jsonrpc: '2.0', id: 1, method: 'ping' });
    expect(res.status).toBe(401);
    const ok = await rpc(tokens.aliceRead, 'ping');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ jsonrpc: '2.0', id: nextId - 1, result: {} });
  });

  it('answers 401 once the token is revoked on the web', async () => {
    const token = await tokenFor(alice.accountId, 'read');
    expect((await rpc(token, 'ping')).status).toBe(200);
    const [row] = await app.handle.db.select({ id: personalTokens.id }).from(personalTokens).where(eq(personalTokens.last4, token.slice(-4)));
    expect((await apiRequest(app, alice.cookie, 'DELETE', `/api/tokens/${row?.id ?? ''}`)).status).toBe(204);
    const res = await rpc(token, 'ping');
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toContain('invalid_token');
  });

  it('records the last use on the token', async () => {
    const token = await tokenFor(alice.accountId, 'read');
    await rpc(token, 'ping');
    const list = await apiRequest(app, alice.cookie, 'GET', '/api/tokens');
    const mine = (list.body as { items: { last4: string; lastUsedAt: string | null }[] }).items.find((t) => t.last4 === token.slice(-4));
    expect(mine?.lastUsedAt).not.toBeNull();
  });
});

describe('the protocol', () => {
  it('initialize names the server and its capabilities', async () => {
    const res = await rpc(tokens.aliceRead, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(res.body).toMatchObject({ result: { protocolVersion: '2025-06-18', capabilities: { tools: {}, prompts: {} }, serverInfo: { name: 'hanhtrinh' } } });
  });

  it('tools/list holds every tool with a JSON Schema and a read-only hint that matches its scope', async () => {
    const res = await rpc(tokens.aliceRead, 'tools/list');
    const tools = (res.body as { result: { tools: { name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }[] } }).result.tools;
    const names = tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'get_profile_summary',
        'compare_income_years',
        'search_history',
        'upsert_position',
        'add_achievement',
        'set_income_year',
        'add_salary_change',
        'upsert_skill',
        'add_certification',
        'add_journal_entry',
        'update_profile',
        'get_plan_progress',
        'upsert_goal',
        'set_milestone_status',
        'request_artwork',
        'get_artwork_status',
        'get_public_cv_link',
        'get_assessment_context',
        'save_assessment',
      ]),
    );
    for (const tool of tools) expect(tool.inputSchema.type, tool.name).toBe('object');
    const readTools = new Set([
      'get_profile_summary',
      'compare_income_years',
      'search_history',
      'list_records',
      'list_work_items',
      'list_work_time',
      'list_follow_ups',
      'get_work_sync_settings',
      'get_plan_progress',
      'get_artwork_status',
      'get_public_cv_link',
      'get_assessment_context',
      'list_assessments',
      'get_assessment',
      'list_recommendations',
      'get_reminders',
    ]);
    for (const tool of tools) expect(tool.annotations.readOnlyHint, tool.name).toBe(readTools.has(tool.name));
  });

  it('prompts/list answers a list; prompts/get of an unknown prompt is invalid params', async () => {
    const listed = (await rpc(tokens.aliceRead, 'prompts/list')).body as { result: { prompts: { name: string }[] } };
    expect(listed.result.prompts.map((p) => p.name)).toEqual(['danh-gia-nang-luc', 'skill-review']);
    expect((await rpc(tokens.aliceRead, 'prompts/get', { name: 'nope' })).body).toMatchObject({ error: { code: RPC.INVALID_PARAMS } });
  });

  it('refuses unknown methods and tools, batches, non-JSON-RPC and bad JSON; takes notifications', async () => {
    expect((await rpc(tokens.aliceRead, 'nope/nothing')).body).toMatchObject({ error: { code: RPC.METHOD_NOT_FOUND } });
    expect((await rpc(tokens.aliceRead, 'tools/call', { name: 'drop_everything' })).body).toMatchObject({ error: { code: RPC.INVALID_PARAMS } });
    const auth = { Authorization: `Bearer ${tokens.aliceRead}` };
    const batch = await app.http().post('/mcp').set(auth).send([{ jsonrpc: '2.0', id: 1, method: 'ping' }]);
    expect(batch.status).toBe(400);
    expect(batch.body).toMatchObject({ error: { code: RPC.INVALID_REQUEST } });
    expect((await app.http().post('/mcp').set(auth).send({ id: 1, method: 'ping' })).status).toBe(400);
    const badJson = await app.http().post('/mcp').set(auth).set('Content-Type', 'application/json').send('{"jsonrpc":');
    expect(badJson.status).toBe(400);
    expect(badJson.body).toMatchObject({ error: { code: RPC.PARSE_ERROR } });
    expect((await app.http().post('/mcp').set(auth).send({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    expect((await app.http().get('/mcp').set(auth)).status).toBe(405);
  });
});

describe('scope', () => {
  it('a read token is refused every write tool with a JSON-RPC error, and nothing is written', async () => {
    const res = await rpc(tokens.aliceRead, 'tools/call', { name: 'set_income_year', arguments: { year: 2030, netActual: 1 } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ error: { code: RPC.INSUFFICIENT_SCOPE } });
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/income-years/2030')).status).toBe(404);
    for (const name of ['upsert_position', 'add_journal_entry', 'update_profile']) {
      expect((await rpc(tokens.aliceRead, 'tools/call', { name, arguments: {} })).body, name).toMatchObject({ error: { code: RPC.INSUFFICIENT_SCOPE } });
    }
  });

  it('a read token may call the read tools', async () => {
    await okTool(tokens.aliceRead, 'get_profile_summary');
  });
});

describe('writing and reading back', () => {
  it('"2025 net 600 million", then "compare 2024 with 2025"', async () => {
    await okTool(tokens.aliceWrite, 'set_income_year', { year: 2024, netActual: 450_000_000, grossActual: 520_000_000 });
    const set = await okTool(tokens.aliceWrite, 'set_income_year', { year: 2025, netActual: 600_000_000, estimated: true });
    expect(set.incomeYear).toMatchObject({ year: 2025, netActual: 600_000_000, estimated: true });

    const compared = await okTool(tokens.aliceRead, 'compare_income_years', { yearA: 2024, yearB: 2025 });
    expect(compared).toMatchObject({
      currency: 'VND',
      yearA: { year: 2024, netActual: 450_000_000 },
      yearB: { year: 2025, netActual: 600_000_000 },
      changes: { netActual: { from: 450_000_000, to: 600_000_000, difference: 150_000_000, percent: 33.3 } },
      missingYears: [],
    });
    expect(compared.changes).not.toHaveProperty('grossActual');
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/income-years/2025')).body).toMatchObject({ netActual: 600_000_000 });
    expect((await okTool(tokens.aliceRead, 'compare_income_years', { yearA: 2019, yearB: 2025 })).missingYears).toEqual([2019]);
  });

  it('jobs, achievements, skills, certifications, journal and profile round-trip; search finds them', async () => {
    const made = await okTool(tokens.aliceWrite, 'upsert_position', { company: 'Công ty Lương Sơn', title: 'Backend Developer', startDate: '2019-07-01', estimated: true });
    const positionId = (made.position as { id: string }).id;
    expect(made.action).toBe('created');
    const changed = await okTool(tokens.aliceWrite, 'upsert_position', { id: positionId, endDate: '2022-03-01', leaveReason: 'Kubernetes migration done' });
    expect(changed).toMatchObject({ action: 'updated', position: { company: 'Công ty Lương Sơn', endDate: '2022-03-01' } });
    await okTool(tokens.aliceWrite, 'add_achievement', { positionId, kind: 'achievement', title: 'Cut infra cost 30%' });
    await okTool(tokens.aliceWrite, 'add_salary_change', { effectiveOn: '2019-07-01', monthlySalary: 20_000_000, reason: 'joined', positionId });

    const skill = await okTool(tokens.aliceWrite, 'upsert_skill', { name: 'TypeScript', level: 3 });
    const again = await okTool(tokens.aliceWrite, 'upsert_skill', { name: 'typescript', level: 4 });
    expect(again).toMatchObject({ action: 'updated', skill: { id: (skill.skill as { id: string }).id, level: 4 } });
    await okTool(tokens.aliceWrite, 'add_certification', { name: 'AWS SAA' });
    await okTool(tokens.aliceWrite, 'add_journal_entry', { happenedOn: '2025-11-20', content: 'Sếp khen bản thiết kế API', tags: ['praise'] });
    expect(await okTool(tokens.aliceWrite, 'update_profile', { headline: 'Senior Backend Engineer' })).toMatchObject({ profile: { headline: 'Senior Backend Engineer' } });

    const summary = await okTool(tokens.aliceRead, 'get_profile_summary');
    expect(summary).toMatchObject({
      profile: { headline: 'Senior Backend Engineer' },
      positions: [{ id: positionId, achievements: [{ title: 'Cut infra cost 30%' }] }],
      skills: [{ name: 'TypeScript', level: 4 }],
      counts: { positions: 1, skills: 1, certifications: 1, journalEntries: 1 },
      salarySteps: [{ effectiveOn: '2019-07-01', reason: 'joined', positionId }],
      amountsHidden: true,
    });
    // No amount reaches the AI unless it asks for them.
    expect(JSON.stringify(summary)).not.toContain('20000000');
    expect(await okTool(tokens.aliceRead, 'get_profile_summary', { include_income: true })).toMatchObject({
      salarySteps: [{ monthlySalary: 20_000_000 }],
      currency: 'VND',
    });

    expect(await okTool(tokens.aliceRead, 'search_history', { query: 'luong son' })).toMatchObject({ total: 1, results: [{ kind: 'position', id: positionId }] });
    expect(await okTool(tokens.aliceRead, 'search_history', { query: 'KUBERNETES' })).toMatchObject({ total: 1 });
    expect(await okTool(tokens.aliceRead, 'search_history', { query: 'thiet ke' })).toMatchObject({ results: [{ kind: 'journal' }] });
    expect(await okTool(tokens.aliceRead, 'search_history', { query: 'infra cost' })).toMatchObject({ results: [{ kind: 'achievement', company: 'Công ty Lương Sơn' }] });
  });

  it('bad arguments and refusals come back as tool errors the model can act on', async () => {
    const bad = await callTool(tokens.aliceWrite, 'set_income_year', { year: 2025, netActual: '600 triệu' });
    expect(bad.isError).toBe(true);
    expect(bad.content[0]?.text).toContain('invalid_arguments');
    const missing = await callTool(tokens.aliceWrite, 'upsert_position', { title: 'No company', startDate: '2020-01-01' });
    expect(missing.content[0]?.text).toContain('invalid_arguments');
    const order = await callTool(tokens.aliceWrite, 'upsert_position', { company: 'A', title: 'B', startDate: '2020-01-01', endDate: '2019-01-01' });
    expect(order.isError).toBe(true);
    const noPosition = await callTool(tokens.aliceWrite, 'add_achievement', { positionId: crypto.randomUUID(), kind: 'project', title: 'x' });
    expect(noPosition.content[0]?.text).toContain('not_found');
  });
});

describe('the roadmap', () => {
  const year = Number(saigonToday(new Date()).slice(0, 4));

  it('a goal with milestones, a milestone marked done, the plan shows the progress', async () => {
    const made = await okTool(tokens.aliceWrite, 'upsert_goal', {
      horizon: 1,
      targetYear: year,
      title: 'Ship the side project',
      kind: 'other',
      milestones: [{ title: 'Write the spec', dueOn: `${year}-12-31` }],
    });
    const goal = made.goal as { id: string; milestones: { id: string }[]; progress: number };
    expect(made.action).toBe('created');
    expect(goal.progress).toBe(0);
    const milestoneId = goal.milestones[0]?.id ?? '';
    expect(await okTool(tokens.aliceWrite, 'set_milestone_status', { milestoneId, status: 'done' })).toMatchObject({ milestone: { id: milestoneId, status: 'done' } });

    const plan = await okTool(tokens.aliceRead, 'get_plan_progress');
    expect(plan).toMatchObject({ year, thisYear: [{ id: goal.id, progress: 1, achieved: true }], goalCount: 1, achievedCount: 1 });

    const renamed = await okTool(tokens.aliceWrite, 'upsert_goal', { id: goal.id, title: 'Ship it' });
    expect(renamed).toMatchObject({ action: 'updated', goal: { id: goal.id, title: 'Ship it', kind: 'other' } });
  });

  it('an income goal needs its criterion; a read token cannot mark a milestone', async () => {
    const missing = await callTool(tokens.aliceWrite, 'upsert_goal', { horizon: 3, targetYear: year + 2, title: 'Net 1 tỷ', kind: 'income' });
    expect(missing.content[0]?.text).toContain('invalid_arguments');
    const res = await rpc(tokens.aliceRead, 'tools/call', { name: 'set_milestone_status', arguments: { milestoneId: crypto.randomUUID(), status: 'done' } });
    expect(res.body).toMatchObject({ error: { code: RPC.INSUFFICIENT_SCOPE } });
  });
});

describe('isolation', () => {
  it("Bob's token never reads or changes Alice's data", async () => {
    const alicePosition = ((await okTool(tokens.aliceRead, 'get_profile_summary')).positions as { id: string }[])[0]?.id ?? '';
    expect(alicePosition).not.toBe('');

    const bobSummary = await okTool(tokens.bobWrite, 'get_profile_summary');
    expect(bobSummary).toMatchObject({ positions: [], incomeSeries: [], skills: [], counts: { positions: 0, certifications: 0, journalEntries: 0 } });
    const text = JSON.stringify(bobSummary);
    expect(text).not.toContain('600000000');
    expect(text).not.toContain(alicePosition);

    expect(await okTool(tokens.bobWrite, 'compare_income_years', { yearA: 2024, yearB: 2025 })).toMatchObject({ yearA: null, yearB: null, missingYears: [2024, 2025] });
    expect(await okTool(tokens.bobWrite, 'search_history', { query: 'luong' })).toMatchObject({ total: 0 });

    const takeOver = await callTool(tokens.bobWrite, 'upsert_position', { id: alicePosition, title: 'Taken over' });
    expect(takeOver.content[0]?.text).toContain('not_found');
    const plant = await callTool(tokens.bobWrite, 'add_achievement', { positionId: alicePosition, kind: 'project', title: 'Planted' });
    expect(plant.content[0]?.text).toContain('not_found');
    const salary = await callTool(tokens.bobWrite, 'add_salary_change', { effectiveOn: '2020-01-01', monthlySalary: 1, reason: 'raise', positionId: alicePosition });
    expect(salary.content[0]?.text).toContain('position_not_found');

    const aliceGoal = ((await okTool(tokens.aliceRead, 'get_plan_progress')).thisYear as { id: string; milestones: { id: string }[] }[])[0];
    expect(await okTool(tokens.bobWrite, 'get_plan_progress')).toMatchObject({ thisYear: [], goalCount: 0 });
    const mark = await callTool(tokens.bobWrite, 'set_milestone_status', { milestoneId: aliceGoal?.milestones[0]?.id ?? '', status: 'todo' });
    expect(mark.content[0]?.text).toContain('not_found');
    const goalTakeOver = await callTool(tokens.bobWrite, 'upsert_goal', { id: aliceGoal?.id ?? '', title: 'Taken over' });
    expect(goalTakeOver.content[0]?.text).toContain('not_found');

    // Bob writing the same year leaves Alice's untouched.
    await okTool(tokens.bobWrite, 'set_income_year', { year: 2025, netActual: 1 });
    expect(await okTool(tokens.aliceRead, 'compare_income_years', { yearA: 2025, yearB: 2025 })).toMatchObject({ yearA: { netActual: 600_000_000 } });
    expect((await apiRequest(app, alice.cookie, 'GET', `/api/positions/${alicePosition}`)).body).toMatchObject({ title: 'Backend Developer' });
  });
});

describe('rate limit', () => {
  it(`allows ${MCP_CALLS_PER_MINUTE} requests a minute per token, then 429 with Retry-After; other tokens keep going`, async () => {
    const token = await tokenFor(bob.accountId, 'read');
    for (let i = 0; i < MCP_CALLS_PER_MINUTE; i += 1) expect((await rpc(token, 'ping')).status).toBe(200);
    const over = await rpc(token, 'ping');
    expect(over.status).toBe(429);
    expect(over.headers['retry-after']).toBe('60');
    expect(over.body).toMatchObject({ error: 'rate-limited' });
    expect((await rpc(tokens.bobWrite, 'ping')).status).toBe(200);
  });
});
