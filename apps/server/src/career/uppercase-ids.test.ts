/** An id may come in uppercase (Postgres takes it as the same uuid): what is sealed for its row must still open. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mcpTestClient } from '../mcp/mcp-test-client';
import { apiRequest, startTestApp, type ApiMethod, type TestApp } from '../test-support';

let app: TestApp;
let cookie = '';
let accountId = '';

beforeAll(async () => {
  app = await startTestApp();
  ({ accountId, cookie } = await app.signIn('uppercase'));
});
afterAll(() => app.close());

async function api(method: ApiMethod, path: string, body?: object): Promise<Record<string, unknown>> {
  const res = await apiRequest(app, cookie, method, path, body);
  expect(res.status, `${method} ${path}`).toBeLessThan(300);
  return res.body as Record<string, unknown>;
}

it('a salary change', async () => {
  const id = String((await api('POST', '/api/salary-changes', { effectiveOn: '2025-01-01', monthlySalary: 10, reason: 'raise', note: 'Old' })).id);
  await api('PATCH', `/api/salary-changes/${id.toUpperCase()}`, { monthlySalary: 20, note: 'New' });
  const read = await api('GET', `/api/salary-changes/${id}`);
  expect(read).toMatchObject({ id, monthlySalary: 20, note: 'New' });
  expect(read).not.toHaveProperty('unreadable');
});

it('a journal entry, over the web and MCP', async () => {
  const mcp = mcpTestClient(app);
  const token = await mcp.token(accountId, 'read_write');
  const id = String((await api('POST', '/api/journal', { happenedOn: '2025-01-01', content: 'Old' })).id);
  await api('PATCH', `/api/journal/${id.toUpperCase()}`, { content: 'Web' });
  expect(await api('GET', `/api/journal/${id}`)).toMatchObject({ id, content: 'Web' });
  await mcp.ok(token, 'update_journal_entry', { id: id.toUpperCase(), content: 'MCP' });
  expect(await api('GET', `/api/journal/${id}`)).toMatchObject({ id, content: 'MCP' });
});

it('the threshold of an income goal', async () => {
  const id = String((await api('POST', '/api/goals', { horizon: 1, targetYear: 2027, kind: 'income', title: 'Net', incomeField: 'net', incomeThreshold: 100 })).id);
  await api('PATCH', `/api/goals/${id.toUpperCase()}`, { kind: 'income', incomeField: 'net', incomeThreshold: 200 });
  const read = await api('GET', `/api/goals/${id}`);
  expect(read).toMatchObject({ id, incomeThreshold: 200 });
  expect(read).not.toHaveProperty('unreadable');
});
