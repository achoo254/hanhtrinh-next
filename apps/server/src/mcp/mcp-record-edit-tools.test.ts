/**
 * The MCP tools that change and delete career records, and list_records, end to end on PGlite: each does what the
 * web's PATCH or DELETE route does (read back through the web API), another account's id answers not_found and
 * changes nothing, a read token is refused, and the annotations mark exactly the deleting tools destructive.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { mcpTestClient, type McpTestClient } from './mcp-test-client';

let app: TestApp;
let mcp: McpTestClient;
let alice: { accountId: string; cookie: string };
const tokens = { alice: '', aliceRead: '', bob: '' };

beforeAll(async () => {
  app = await startTestApp();
  mcp = mcpTestClient(app);
  alice = await app.signIn('alice');
  const bob = await app.signIn('bob');
  tokens.alice = await mcp.token(alice.accountId, 'read_write');
  tokens.aliceRead = await mcp.token(alice.accountId, 'read');
  tokens.bob = await mcp.token(bob.accountId, 'read_write');
});
afterAll(async () => {
  await app.close();
});

const idOf = (value: unknown): string => (value as { id: string }).id;
const webGet = (path: string) => apiRequest(app, alice.cookie, 'GET', path);

async function alicePosition(company: string): Promise<string> {
  return idOf((await mcp.ok(tokens.alice, 'upsert_position', { company, title: 'Engineer', startDate: '2020-01-01' })).position);
}

describe('changing records', () => {
  it('upsert_position writes and returns the industry, the summaries carry it, Bob cannot change it', async () => {
    const made = await mcp.ok(tokens.alice, 'upsert_position', { company: 'Pharma Co', title: 'Kho', startDate: '2020-01-01', industry: ' Dược phẩm ' });
    const id = idOf(made.position);
    expect(made.position).toMatchObject({ industry: 'Dược phẩm' });
    expect((await mcp.ok(tokens.alice, 'upsert_position', { id, industry: 'Y tế dự phòng' })).position).toMatchObject({ industry: 'Y tế dự phòng', company: 'Pharma Co' });
    expect((await webGet(`/api/positions/${id}`)).body).toMatchObject({ industry: 'Y tế dự phòng' });

    const listed = (value: unknown): unknown => (value as { id: string }[]).find((p) => p.id === id);
    expect(listed((await mcp.ok(tokens.aliceRead, 'get_profile_summary')).positions)).toMatchObject({ industry: 'Y tế dự phòng' });
    expect(listed((await mcp.ok(tokens.aliceRead, 'get_assessment_context')).positions)).toMatchObject({ industry: 'Y tế dự phòng' });

    expect((await mcp.fail(tokens.alice, 'upsert_position', { id, industry: 'x'.repeat(81) })).code).toBe('invalid_arguments');
    expect((await mcp.fail(tokens.bob, 'upsert_position', { id, industry: 'Taken' })).code).toBe('not_found');
    expect((await mcp.ok(tokens.alice, 'upsert_position', { id, industry: null })).position).toMatchObject({ industry: null });
  });

  it('update_salary_change changes amount, note and job; Bob cannot, nor link his to Alice\'s job', async () => {
    const positionId = await alicePosition('Salary Co');
    const id = idOf((await mcp.ok(tokens.alice, 'add_salary_change', { effectiveOn: '2021-01-01', monthlySalary: 30_000_000, reason: 'joined' })).salaryChange);
    const changed = await mcp.ok(tokens.alice, 'update_salary_change', { id, monthlySalary: 32_000_000, note: 'sau thử việc', positionId, estimated: true });
    expect(changed.salaryChange).toMatchObject({ id, monthlySalary: 32_000_000, note: 'sau thử việc', positionId, estimated: true });
    expect((await webGet(`/api/salary-changes/${id}`)).body).toMatchObject({ monthlySalary: 32_000_000 });

    expect((await mcp.fail(tokens.bob, 'update_salary_change', { id, monthlySalary: 1 })).code).toBe('not_found');
    const bobSalary = idOf((await mcp.ok(tokens.bob, 'add_salary_change', { effectiveOn: '2021-01-01', monthlySalary: 1, reason: 'joined' })).salaryChange);
    expect((await mcp.fail(tokens.bob, 'update_salary_change', { id: bobSalary, positionId })).code).toBe('position_not_found');
    expect((await webGet(`/api/salary-changes/${id}`)).body).toMatchObject({ monthlySalary: 32_000_000 });
  });

  it('update_achievement changes fields and moves it to another job; never into or out of another account', async () => {
    const from = await alicePosition('First Co');
    const to = await alicePosition('Second Co');
    const id = idOf((await mcp.ok(tokens.alice, 'add_achievement', { positionId: from, kind: 'project', title: 'Filed wrong' })).achievement);
    const moved = await mcp.ok(tokens.alice, 'update_achievement', { id, positionId: to, title: 'Filed right', achievedOn: '2021-06-01' });
    expect(moved.achievement).toMatchObject({ id, positionId: to, title: 'Filed right', achievedOn: '2021-06-01' });
    expect((await webGet(`/api/positions/${to}/achievements`)).body).toMatchObject({ items: [{ id, title: 'Filed right' }] });
    expect((await webGet(`/api/positions/${from}/achievements`)).body).toMatchObject({ items: [] });

    expect((await mcp.fail(tokens.bob, 'update_achievement', { id, title: 'Taken' })).code).toBe('not_found');
    const bobPosition = idOf((await mcp.ok(tokens.bob, 'upsert_position', { company: 'Bob Co', title: 'X', startDate: '2020-01-01' })).position);
    const bobAchievement = idOf((await mcp.ok(tokens.bob, 'add_achievement', { positionId: bobPosition, kind: 'project', title: 'Bob' })).achievement);
    expect((await mcp.fail(tokens.bob, 'update_achievement', { id: bobAchievement, positionId: to })).code).toBe('position_not_found');
    expect((await mcp.fail(tokens.alice, 'update_achievement', { id, positionId: bobPosition })).code).toBe('position_not_found');
    expect((await webGet(`/api/positions/${to}/achievements`)).body).toMatchObject({ items: [{ id, positionId: to }] });
  });

  it('update_certification and update_journal_entry change only the fields given', async () => {
    const certId = idOf((await mcp.ok(tokens.alice, 'add_certification', { name: 'CKA', issuer: 'CNCF' })).certification);
    expect((await mcp.ok(tokens.alice, 'update_certification', { id: certId, issuedOn: '2024-05-01', issuer: null })).certification).toMatchObject({ name: 'CKA', issuer: null, issuedOn: '2024-05-01' });
    const entryId = idOf((await mcp.ok(tokens.alice, 'add_journal_entry', { happenedOn: '2025-01-02', content: 'Demo ok', tags: ['demo'] })).journalEntry);
    expect((await mcp.ok(tokens.alice, 'update_journal_entry', { id: entryId, tags: ['demo', 'praise'] })).journalEntry).toMatchObject({ content: 'Demo ok', tags: ['demo', 'praise'], showOnTimeline: true });
    expect((await mcp.ok(tokens.alice, 'update_journal_entry', { id: entryId, showOnTimeline: false })).journalEntry).toMatchObject({ content: 'Demo ok', showOnTimeline: false });

    expect((await mcp.fail(tokens.bob, 'update_certification', { id: certId, name: 'Taken' })).code).toBe('not_found');
    expect((await mcp.fail(tokens.bob, 'update_journal_entry', { id: entryId, content: 'Taken' })).code).toBe('not_found');
    expect((await webGet(`/api/certifications/${certId}`)).body).toMatchObject({ name: 'CKA' });
    expect((await webGet(`/api/journal/${entryId}`)).body).toMatchObject({ content: 'Demo ok' });
  });

  it('upsert_skill says a new skill needs a level, and keeps working without one for a change', async () => {
    const missing = await mcp.fail(tokens.alice, 'upsert_skill', { name: 'Elixir' });
    expect(missing.code).toBe('invalid_arguments');
    expect(missing.message).toContain('level');
    await mcp.ok(tokens.alice, 'upsert_skill', { name: 'Elixir', level: 2 });
    expect((await mcp.ok(tokens.alice, 'upsert_skill', { name: 'elixir', startedYear: 2022 })).skill).toMatchObject({ level: 2, startedYear: 2022 });
  });
});

describe('list_records', () => {
  it('lists the full records of one kind with paging; Bob sees none of Alice\'s', async () => {
    for (const day of ['2025-03-01', '2025-03-02', '2025-03-03']) await mcp.ok(tokens.alice, 'add_journal_entry', { happenedOn: day, content: `Ngày ${day}` });
    const page = await mcp.ok(tokens.aliceRead, 'list_records', { kind: 'journal', limit: 2, offset: 1 });
    expect(page).toMatchObject({ kind: 'journal', offset: 1, items: [{ happenedOn: '2025-03-02' }, { happenedOn: '2025-03-01' }] });
    expect(page.total).toBeGreaterThanOrEqual(3);
    expect((await mcp.ok(tokens.aliceRead, 'list_records', { kind: 'certifications' })).items).toEqual([expect.objectContaining({ name: 'CKA' })]);
    expect(await mcp.ok(tokens.aliceRead, 'list_records', { kind: 'salary_changes' })).toMatchObject({ currency: 'VND', items: [{ monthlySalary: 32_000_000 }] });
    expect(await mcp.ok(tokens.bob, 'list_records', { kind: 'journal' })).toMatchObject({ total: 0, items: [] });
    expect((await mcp.fail(tokens.aliceRead, 'list_records', { kind: 'tokens' })).code).toBe('invalid_arguments');
  });
});

describe('deleting records', () => {
  it('each delete tool deletes the account\'s own record, and answers not_found to another account', async () => {
    const positionId = await alicePosition('Delete Co');
    const achievementId = idOf((await mcp.ok(tokens.alice, 'add_achievement', { positionId, kind: 'achievement', title: 'Gone' })).achievement);
    const salaryId = idOf((await mcp.ok(tokens.alice, 'add_salary_change', { effectiveOn: '2022-01-01', monthlySalary: 5, reason: 'raise' })).salaryChange);
    const skillId = idOf((await mcp.ok(tokens.alice, 'upsert_skill', { name: 'Cobol', level: 1 })).skill);
    const certId = idOf((await mcp.ok(tokens.alice, 'add_certification', { name: 'Old cert' })).certification);
    const entryId = idOf((await mcp.ok(tokens.alice, 'add_journal_entry', { happenedOn: '2025-05-05', content: 'Xoá đi' })).journalEntry);
    await mcp.ok(tokens.alice, 'set_income_year', { year: 2015, netActual: 100 });

    const cases: readonly { tool: string; args: object; web: string }[] = [
      { tool: 'delete_achievement', args: { id: achievementId }, web: `/api/positions/${positionId}/achievements/${achievementId}` },
      { tool: 'delete_position', args: { id: positionId }, web: `/api/positions/${positionId}` },
      { tool: 'delete_salary_change', args: { id: salaryId }, web: `/api/salary-changes/${salaryId}` },
      { tool: 'delete_skill', args: { id: skillId }, web: `/api/skills/${skillId}` },
      { tool: 'delete_certification', args: { id: certId }, web: `/api/certifications/${certId}` },
      { tool: 'delete_journal_entry', args: { id: entryId }, web: `/api/journal/${entryId}` },
      { tool: 'delete_income_year', args: { year: 2015 }, web: '/api/income-years/2015' },
    ];
    for (const { tool, args, web } of cases) {
      expect((await mcp.fail(tokens.bob, tool, args)).code, tool).toBe('not_found');
      if (!web.includes('/achievements/')) expect((await webGet(web)).status, `${tool} must leave Alice's record`).toBe(200);
      const deleted = await mcp.ok(tokens.alice, tool, args);
      expect(deleted, tool).toHaveProperty('deleted');
      if (!web.includes('/achievements/')) expect((await webGet(web)).status, tool).toBe(404);
      expect((await mcp.fail(tokens.alice, tool, args)).code, `${tool} twice`).toBe('not_found');
    }
  });
});

const NEW_WRITE_TOOLS = [
  'update_salary_change',
  'update_achievement',
  'update_certification',
  'update_journal_entry',
  'upsert_milestone',
  'carry_over_goal',
  'set_portrait_keep',
  'delete_portrait',
  'accept_recommendation',
  'dismiss_recommendation',
  'set_recommendation_status',
  'dismiss_reminder',
  'delete_position',
  'delete_achievement',
  'delete_income_year',
  'delete_salary_change',
  'delete_skill',
  'delete_certification',
  'delete_journal_entry',
  'delete_goal',
  'delete_milestone',
];

describe('scope and annotations', () => {
  it('a read token is refused every new write and delete tool', async () => {
    for (const name of NEW_WRITE_TOOLS) await mcp.refusedScope(tokens.aliceRead, name, { id: crypto.randomUUID() });
    await mcp.refusedScope(tokens.aliceRead, 'delete_income_year', { year: 2025 });
  });

  it('exactly the deleting tools are destructive; every delete description says to ask first', async () => {
    const res = await app.http().post('/mcp').set('Authorization', `Bearer ${tokens.aliceRead}`).send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = (res.body as { result: { tools: { name: string; description: string; annotations: { destructiveHint: boolean } }[] } }).result.tools;
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining([...NEW_WRITE_TOOLS, 'list_records', 'list_assessments', 'get_assessment', 'list_recommendations', 'get_reminders']));
    for (const tool of tools) {
      const deletes = tool.name.startsWith('delete_');
      expect(tool.annotations.destructiveHint, tool.name).toBe(deletes);
      if (deletes) expect(tool.description, tool.name).toMatch(/for good.*Ask the person to confirm first/);
    }
    expect(names).not.toEqual(expect.arrayContaining(['create_token']));
    expect(names.filter((name) => /token|account/.test(name))).toEqual([]);
  });

  it('the server instructions no longer claim nothing deletes, and ask before deleting', async () => {
    const res = await app.http().post('/mcp').set('Authorization', `Bearer ${tokens.aliceRead}`).send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    const { instructions } = (res.body as { result: { instructions: string } }).result;
    expect(instructions).not.toContain('Nothing here deletes data');
    expect(instructions).toContain('delete for good');
  });
});
