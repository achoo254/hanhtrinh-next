/**
 * What the work overview reads, end to end on PGlite: a work item's project and blocker are sealed like its title, its
 * due date and focus day round-trip; time entries and follow-ups may only name the account's own work items, a deleted
 * item takes its time with it but leaves its follow-ups, follow-up text is sealed, open follow-ups come first, and the
 * MCP tools log time and keep follow-ups through the same repositories.
 */
import { workFollowUps, workItems, workTimeEntries } from '@hanhtrinh/db';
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
  owner = await app.signIn('tracking-owner');
  other = await app.signIn('tracking-other');
});
afterAll(async () => {
  await app.close();
});

const idOf = (value: unknown): string => (value as { id: string }).id;
const api = (method: ApiMethod, path: string, body?: object) => apiRequest(app, owner.cookie, method, path, body);
const today = saigonToday(new Date());

async function newItem(cookie = owner.cookie): Promise<string> {
  return idOf((await apiRequest(app, cookie, 'POST', '/api/work-items', { title: 'Object storage' })).body);
}

describe('work items: project, due date, focus and blocker', () => {
  it('round-trip, with project and blocker sealed in the database', async () => {
    const made = await api('POST', '/api/work-items', { title: 'Sign agent commands', project: 'OneDash', dueOn: '2026-12-20', focusOn: today, blocker: 'Waiting for the portal team' });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ project: 'OneDash', dueOn: '2026-12-20', focusOn: today, blocker: 'Waiting for the portal team' });
    const id = idOf(made.body);
    const [stored] = await app.handle.db.select().from(workItems).where(eq(workItems.id, id));
    expect(stored?.project).not.toContain('OneDash');
    expect(stored?.blocker).not.toContain('portal');

    expect((await api('PATCH', `/api/work-items/${id}`, { blocker: null, focusOn: null })).body).toMatchObject({ blocker: null, focusOn: null, project: 'OneDash' });
  });
});

describe('time entries', () => {
  it('log time on an own item, list it, and refuse another account’s item', async () => {
    const workItemId = await newItem();
    const made = await api('POST', '/api/work-time', { workItemId, spentOn: today, minutes: 90 });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ workItemId, spentOn: today, minutes: 90 });
    const list = await api('GET', '/api/work-time');
    expect((list.body as { items: unknown[] }).items).toContainEqual(expect.objectContaining({ id: idOf(made.body), minutes: 90 }));

    const foreign = await newItem(other.cookie);
    expect(await api('POST', '/api/work-time', { workItemId: foreign, spentOn: today, minutes: 30 })).toMatchObject({ status: 404, body: { error: 'work-item-not-found' } });
    expect((await api('POST', '/api/work-time', { workItemId, spentOn: today, minutes: 0 })).status).toBe(400);
    expect((await api('POST', '/api/work-time', { workItemId, spentOn: today, minutes: 1441 })).status).toBe(400);
  });

  it('go with their item when it is deleted', async () => {
    const workItemId = await newItem();
    await api('POST', '/api/work-time', { workItemId, spentOn: today, minutes: 15 });
    expect((await api('DELETE', `/api/work-items/${workItemId}`)).status).toBe(204);
    expect(await app.handle.db.select().from(workTimeEntries).where(eq(workTimeEntries.workItemId, workItemId))).toEqual([]);
  });
});

describe('follow-ups', () => {
  it('round-trip sealed, list open ones first, and stay when their item is deleted', async () => {
    const workItemId = await newItem();
    const closed = await api('POST', '/api/work-follow-ups', { kind: 'decision', title: 'Keep Drive data on delete', happenedOn: '2026-12-01', doneOn: '2026-12-02' });
    const open = await api('POST', '/api/work-follow-ups', { kind: 'meeting', title: 'Review with CMO', note: 'Split approval columns', workItemId, happenedOn: '2026-12-09', dueOn: '2026-12-16' });
    expect(open.status).toBe(201);
    expect(open.body).toMatchObject({ kind: 'meeting', title: 'Review with CMO', note: 'Split approval columns', workItemId, dueOn: '2026-12-16', doneOn: null });
    const [stored] = await app.handle.db.select().from(workFollowUps).where(eq(workFollowUps.id, idOf(open.body)));
    expect(stored?.title).not.toContain('CMO');
    expect(stored?.note).not.toContain('approval');

    const ids = ((await api('GET', '/api/work-follow-ups')).body as { items: { id: string }[] }).items.map((item) => item.id);
    expect(ids.indexOf(idOf(open.body))).toBeLessThan(ids.indexOf(idOf(closed.body)));

    expect((await api('DELETE', `/api/work-items/${workItemId}`)).status).toBe(204);
    expect((await api('GET', `/api/work-follow-ups/${idOf(open.body)}`)).body).toMatchObject({ workItemId: null, title: 'Review with CMO' });
  });

  it('refuse an unknown kind and another account’s item, and answer 404 for another account’s follow-up', async () => {
    expect((await api('POST', '/api/work-follow-ups', { kind: 'note', title: 'x', happenedOn: today })).status).toBe(400);
    const foreign = await newItem(other.cookie);
    expect(await api('POST', '/api/work-follow-ups', { kind: 'task', title: 'x', happenedOn: today, workItemId: foreign })).toMatchObject({ status: 404, body: { error: 'work-item-not-found' } });
    const theirs = await apiRequest(app, other.cookie, 'POST', '/api/work-follow-ups', { kind: 'task', title: 'Theirs', happenedOn: today });
    expect((await api('GET', `/api/work-follow-ups/${idOf(theirs.body)}`)).status).toBe(404);
  });
});

describe('work tracking over MCP', () => {
  it('logs time and keeps a follow-up until it is closed', async () => {
    const workItemId = await newItem();
    const token = await mcp.token(owner.accountId, 'read_write');
    const logged = await mcp.ok(token, 'log_work_time', { workItemId, spentOn: today, minutes: 45 });
    expect(logged).toMatchObject({ entry: { workItemId, minutes: 45 } });
    expect((await mcp.ok(token, 'list_work_time', { from: today })).minutes).toBeGreaterThanOrEqual(45);

    const added = await mcp.ok(token, 'add_follow_up', { kind: 'task', title: 'Send the B6 result to the portal team', happenedOn: today, workItemId });
    const followUpId = idOf(added.followUp);
    const openIds = async (): Promise<string[]> => ((await mcp.ok(token, 'list_follow_ups')).items as { id: string }[]).map((item) => item.id);
    expect(await openIds()).toContain(followUpId);
    await mcp.ok(token, 'update_follow_up', { id: followUpId, doneOn: today });
    expect(await openIds()).not.toContain(followUpId);
  });
});

describe('work sync settings', () => {
  it('start at the defaults, keep only what is changed, go back to a default with null, and stay per account', async () => {
    const start = await api('GET', '/api/work-sync-settings');
    expect(start.status).toBe(200);
    expect(start.body).toMatchObject({ settings: { idleGapMinutes: 10, settledAfterMinutes: 20, scanDays: 3, minLogMinutes: 5 }, limits: { scanDays: [1, 30] } });

    const changed = await api('PUT', '/api/work-sync-settings', { idleGapMinutes: 15, scanDays: 7 });
    expect(changed.body).toMatchObject({ settings: { idleGapMinutes: 15, settledAfterMinutes: 20, scanDays: 7, minLogMinutes: 5 } });
    const reset = await api('PUT', '/api/work-sync-settings', { scanDays: null });
    expect(reset.body).toMatchObject({ settings: { idleGapMinutes: 15, scanDays: 3 } });
    expect((await apiRequest(app, other.cookie, 'GET', '/api/work-sync-settings')).body).toMatchObject({ settings: { idleGapMinutes: 10 } });

    const folders = await api('PUT', '/api/work-sync-settings', { skipFolders: [' /personal ', '-sandbox', '/personal', '-sandbox'] });
    expect(folders.body).toMatchObject({ settings: { idleGapMinutes: 15, skipFolders: ['/personal', '-sandbox'] }, skipFolders: { max: 20 } });
    expect((await api('PUT', '/api/work-sync-settings', { skipFolders: [] })).body).toMatchObject({ settings: { skipFolders: [] } });

    for (const body of [{ scanDays: 0 }, { idleGapMinutes: 1.5 }, { settledAfterMinutes: 241 }, { nope: 1 }, { skipFolders: [''] }, { skipFolders: Array.from({ length: 21 }, (_, i) => `/f${i}`) }]) {
      expect((await api('PUT', '/api/work-sync-settings', body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('are read and changed over MCP the same way', async () => {
    const token = await mcp.token(owner.accountId, 'read_write');
    await mcp.ok(token, 'set_work_sync_settings', { minLogMinutes: 2, idleGapMinutes: null });
    expect(await mcp.ok(token, 'get_work_sync_settings', {})).toMatchObject({ settings: { idleGapMinutes: 10, minLogMinutes: 2 }, defaults: { minLogMinutes: 5 } });
  });
});
