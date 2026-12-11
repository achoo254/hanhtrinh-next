/**
 * Work items end to end on PGlite, through the web API and the MCP tools: they round-trip with title and note sealed
 * in the database, the finish date follows the status, the list puts work being done first, another account's ids
 * answer 404 / not_found, deleting a job only unlinks its items, and a finished item becomes an achievement once.
 */
import { workItems } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mcpTestClient, type McpTestClient } from '../mcp/mcp-test-client';
import { apiRequest, startTestApp, type ApiMethod, type TestApp } from '../test-support';
import { saigonToday } from './goal-progress';

let app: TestApp;
let mcp: McpTestClient;
let owner: { accountId: string; cookie: string };
let other: { accountId: string; cookie: string };

beforeAll(async () => {
  app = await startTestApp();
  mcp = mcpTestClient(app);
  owner = await app.signIn('work-owner');
  other = await app.signIn('work-other');
});
afterAll(async () => {
  await app.close();
});

const idOf = (value: unknown): string => (value as { id: string }).id;
const api = (method: ApiMethod, path: string, body?: object) => apiRequest(app, owner.cookie, method, path, body);

async function newPosition(): Promise<string> {
  return idOf((await api('POST', '/api/positions', { company: 'Acme', title: 'Engineer', startDate: '2024-01-01' })).body);
}

describe('work items over the web API', () => {
  it('round-trip with title and note sealed, and the finish date following the status', async () => {
    const positionId = await newPosition();
    const made = await api('POST', '/api/work-items', { title: ' Migrate billing ', note: 'Client X', positionId, startedOn: '2026-12-01' });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ title: 'Migrate billing', note: 'Client X', status: 'doing', positionId, startedOn: '2026-12-01', doneOn: null, achievementId: null });
    const id = idOf(made.body);

    const [stored] = await app.handle.db.select().from(workItems).where(eq(workItems.id, id));
    expect(stored?.title).not.toContain('billing');
    expect(stored?.note).not.toContain('Client');

    const done = await api('PATCH', `/api/work-items/${id}`, { status: 'done' });
    expect(done.body).toMatchObject({ status: 'done', doneOn: saigonToday(new Date()), title: 'Migrate billing' });
    expect((await api('PATCH', `/api/work-items/${id}`, { doneOn: '2026-12-05' })).body).toMatchObject({ doneOn: '2026-12-05' });
    expect((await api('PATCH', `/api/work-items/${id}`, { note: null })).body).toMatchObject({ note: null, doneOn: '2026-12-05' });
    expect((await api('PATCH', `/api/work-items/${id}`, { status: 'paused' })).body).toMatchObject({ status: 'paused', doneOn: null });

    expect((await api('DELETE', `/api/work-items/${id}`)).status).toBe(204);
    expect((await api('GET', `/api/work-items/${id}`)).status).toBe(404);
  });

  it('lists work being done first, then put aside, then finished', async () => {
    const titles = ['Finished', 'Aside', 'Now'];
    await api('POST', '/api/work-items', { title: titles[0], status: 'done', doneOn: '2026-11-01' });
    await api('POST', '/api/work-items', { title: titles[1], status: 'paused' });
    await api('POST', '/api/work-items', { title: titles[2] });
    const items = (await api('GET', '/api/work-items')).body as { items: { title: string; status: string }[] };
    const ours = items.items.filter((item) => titles.includes(item.title)).map((item) => item.status);
    expect(ours).toEqual(['doing', 'paused', 'done']);
  });

  it('refuses bad input and another account', async () => {
    expect((await api('POST', '/api/work-items', { title: '' })).body).toMatchObject({ error: 'invalid-input', field: 'title' });
    expect((await api('POST', '/api/work-items', { title: 'x', status: 'later' })).body).toMatchObject({ field: 'status' });
    expect((await api('POST', '/api/work-items', { title: 'x', startedOn: '2026-12-02', doneOn: '2026-12-01' })).body).toMatchObject({ field: 'doneOn' });

    const theirs = idOf((await apiRequest(app, other.cookie, 'POST', '/api/positions', { company: 'B', title: 'C', startDate: '2020-01-01' })).body);
    expect((await api('POST', '/api/work-items', { title: 'x', positionId: theirs })).body).toMatchObject({ error: 'position-not-found' });
    const mine = idOf((await api('POST', '/api/work-items', { title: 'Mine' })).body);
    expect((await apiRequest(app, other.cookie, 'PATCH', `/api/work-items/${mine}`, { title: 'Taken' })).status).toBe(404);
    expect((await apiRequest(app, other.cookie, 'DELETE', `/api/work-items/${mine}`)).status).toBe(404);
    expect((await api('GET', `/api/work-items/${mine}`)).body).toMatchObject({ title: 'Mine' });
  });

  it('keeps an item when its job is deleted, only without the link', async () => {
    const positionId = await newPosition();
    const id = idOf((await api('POST', '/api/work-items', { title: 'Linked', positionId })).body);
    expect((await api('DELETE', `/api/positions/${positionId}`)).status).toBe(204);
    expect((await api('GET', `/api/work-items/${id}`)).body).toMatchObject({ title: 'Linked', positionId: null });
  });

  it('turns a finished item with a job into an achievement, once', async () => {
    const positionId = await newPosition();
    const id = idOf((await api('POST', '/api/work-items', { title: 'Launch v2', note: 'secret', positionId })).body);
    expect((await api('POST', `/api/work-items/${id}/promote`, { kind: 'achievement' })).body).toMatchObject({ error: 'work-item-not-done' });
    await api('PATCH', `/api/work-items/${id}`, { status: 'done', doneOn: '2026-12-10' });

    const promoted = await api('POST', `/api/work-items/${id}/promote`, { kind: 'achievement' });
    expect(promoted.status).toBe(201);
    const { workItem, achievement } = promoted.body as { workItem: { achievementId: string }; achievement: { id: string } };
    expect(achievement).toMatchObject({ kind: 'achievement', title: 'Launch v2', achievedOn: '2026-12-10', description: null, positionId });
    expect(workItem.achievementId).toBe(achievement.id);
    expect((await api('POST', `/api/work-items/${id}/promote`, { kind: 'project' })).body).toMatchObject({ error: 'work-item-promoted' });

    const loose = idOf((await api('POST', '/api/work-items', { title: 'No job', status: 'done' })).body);
    expect((await api('POST', `/api/work-items/${loose}/promote`, { kind: 'project' })).body).toMatchObject({ error: 'work-item-no-position' });
    expect((await apiRequest(app, other.cookie, 'POST', `/api/work-items/${id}/promote`, { kind: 'project' })).status).toBe(404);
  });
});

describe('work item MCP tools', () => {
  it('add, list, finish, promote and delete; read tokens and other accounts are refused', async () => {
    const write = await mcp.token(owner.accountId, 'read_write');
    const read = await mcp.token(owner.accountId, 'read');
    const stranger = await mcp.token(other.accountId, 'read_write');
    const positionId = await newPosition();

    const id = idOf((await mcp.ok(write, 'add_work_item', { title: 'Write the runbook', positionId })).workItem);
    const listed = await mcp.ok(read, 'list_work_items');
    expect(listed.items).toEqual(expect.arrayContaining([expect.objectContaining({ id, status: 'doing' })]));
    await mcp.refusedScope(read, 'add_work_item', { title: 'x' });

    expect((await mcp.ok(write, 'update_work_item', { id, status: 'done', doneOn: '2026-12-09' })).workItem).toMatchObject({ status: 'done', doneOn: '2026-12-09' });
    const doing = (await mcp.ok(read, 'list_work_items')).items as { id: string }[];
    expect(doing.map((item) => item.id)).not.toContain(id);
    expect((await mcp.ok(read, 'list_work_items', { status: ['done'] })).items).toEqual(expect.arrayContaining([expect.objectContaining({ id })]));

    expect((await mcp.ok(write, 'promote_work_item', { id, kind: 'project' })).achievement).toMatchObject({ kind: 'project', title: 'Write the runbook' });
    expect((await mcp.fail(stranger, 'update_work_item', { id, title: 'x' })).code).toBe('not_found');
    expect((await mcp.fail(stranger, 'delete_work_item', { id })).code).toBe('not_found');
    expect(await mcp.ok(write, 'delete_work_item', { id })).toEqual({ deleted: id });
  });
});
