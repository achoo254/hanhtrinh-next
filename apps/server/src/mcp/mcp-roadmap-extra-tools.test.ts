/**
 * The MCP tools for the rest of what the web does, end to end on PGlite: milestones added, changed and deleted by id,
 * carry-over, goals deleted, the goals of the years ahead in get_plan_progress, past assessments and their
 * recommendations (accept, dismiss with a reason, done, reopen), the portrait's keep switch and deletion, and the
 * dashboard reminders. Another account's ids answer not_found and leave the data as it was.
 */
import { access } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ArtFiles } from '../art/art-files';
import { saigonToday } from '../career/goal-progress';
import { bannersFor } from '../reminders/reminder-store';
import { apiRequest, ORIGIN, startTestApp, type TestApp } from '../test-support';
import { mcpTestClient, type McpTestClient } from './mcp-test-client';

let app: TestApp;
let mcp: McpTestClient;
let alice: { accountId: string; cookie: string };
let bob: { accountId: string; cookie: string };
const tokens = { alice: '', bob: '' };
const year = Number(saigonToday(new Date()).slice(0, 4));

beforeAll(async () => {
  app = await startTestApp();
  mcp = mcpTestClient(app);
  alice = await app.signIn('alice');
  bob = await app.signIn('bob');
  tokens.alice = await mcp.token(alice.accountId, 'read_write');
  tokens.bob = await mcp.token(bob.accountId, 'read_write');
});
afterAll(async () => {
  await app.close();
});

interface GoalOut {
  id: string;
  targetYear: number;
  progress: number;
  milestones: { id: string; title: string; status: string; dueOn: string }[];
}
const goalOf = (value: Record<string, unknown>): GoalOut => value.goal as GoalOut;

describe('the roadmap', () => {
  it('get_plan_progress lists the goals of the years ahead with their milestones and progress', async () => {
    const next = goalOf(
      await mcp.ok(tokens.alice, 'upsert_goal', { horizon: 1, targetYear: year + 1, title: 'Lên Staff', kind: 'other', milestones: [{ title: 'Viết RFC', dueOn: `${year + 1}-03-01` }] }),
    );
    const later = goalOf(await mcp.ok(tokens.alice, 'upsert_goal', { horizon: 5, targetYear: year + 4, title: 'Mở công ty', kind: 'other' }));
    await mcp.ok(tokens.alice, 'set_milestone_status', { milestoneId: next.milestones[0]?.id ?? '', status: 'done' });

    const plan = await mcp.ok(tokens.alice, 'get_plan_progress');
    expect(plan).toMatchObject({ year, thisYear: [], goalCount: 2 });
    expect(plan.nextYears).toMatchObject([
      { id: next.id, targetYear: year + 1, progress: 1, milestones: [{ title: 'Viết RFC', status: 'done' }] },
      { id: later.id, targetYear: year + 4, progress: 0 },
    ]);
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/plan')).body).toMatchObject({ nextYears: [{ id: next.id }, { id: later.id }] });
    expect(await mcp.ok(tokens.bob, 'get_plan_progress')).toMatchObject({ nextYears: [], goalCount: 0 });
  });

  it('upsert_milestone adds and changes by id; delete_milestone and delete_goal delete; Bob reaches none', async () => {
    const goal = goalOf(await mcp.ok(tokens.alice, 'upsert_goal', { horizon: 3, targetYear: year + 2, title: 'Học Go', kind: 'skill', skillName: 'Go', skillLevel: 4 }));
    const added = await mcp.ok(tokens.alice, 'upsert_milestone', { goalId: goal.id, title: 'Go tour', dueOn: `${year + 1}-01-31` });
    expect(added).toMatchObject({ action: 'created', milestone: { goalId: goal.id, status: 'todo' } });
    const milestoneId = (added.milestone as { id: string }).id;
    expect(await mcp.ok(tokens.alice, 'upsert_milestone', { id: milestoneId, dueOn: `${year + 1}-02-28`, note: 'chậm' })).toMatchObject({
      action: 'updated',
      milestone: { id: milestoneId, title: 'Go tour', dueOn: `${year + 1}-02-28`, note: 'chậm' },
    });
    expect((await mcp.fail(tokens.alice, 'upsert_milestone', { title: 'No goal', dueOn: `${year}-12-31` })).code).toBe('invalid_arguments');
    expect((await mcp.fail(tokens.alice, 'upsert_milestone', { goalId: goal.id })).code).toBe('invalid_arguments');

    expect((await mcp.fail(tokens.bob, 'upsert_milestone', { goalId: goal.id, title: 'Planted', dueOn: `${year}-12-31` })).code).toBe('not_found');
    expect((await mcp.fail(tokens.bob, 'upsert_milestone', { id: milestoneId, title: 'Taken' })).code).toBe('not_found');
    expect((await mcp.fail(tokens.bob, 'delete_milestone', { id: milestoneId })).code).toBe('not_found');
    expect((await mcp.fail(tokens.bob, 'delete_goal', { id: goal.id })).code).toBe('not_found');

    expect(await mcp.ok(tokens.alice, 'delete_milestone', { id: milestoneId })).toEqual({ deleted: milestoneId });
    expect((await apiRequest(app, alice.cookie, 'GET', `/api/goals/${goal.id}`)).body).toMatchObject({ milestones: [] });
    expect(await mcp.ok(tokens.alice, 'delete_goal', { id: goal.id })).toEqual({ deleted: goal.id });
    expect((await apiRequest(app, alice.cookie, 'GET', `/api/goals/${goal.id}`)).status).toBe(404);
  });

  it('carry_over_goal moves an unfinished goal of this year with its reason; refuses one ahead; Bob cannot', async () => {
    const goal = goalOf(await mcp.ok(tokens.alice, 'upsert_goal', { horizon: 1, targetYear: year, title: 'Thi CKA', kind: 'other', milestones: [{ title: 'Ôn', dueOn: `${year}-12-31` }] }));
    expect((await mcp.fail(tokens.bob, 'carry_over_goal', { id: goal.id, reason: 'x' })).code).toBe('not_found');
    expect((await mcp.fail(tokens.alice, 'carry_over_goal', { id: goal.id })).code).toBe('invalid_arguments');
    const moved = await mcp.ok(tokens.alice, 'carry_over_goal', { id: goal.id, reason: 'Đổi việc giữa năm' });
    expect(moved.goal).toMatchObject({ id: goal.id, targetYear: year + 1, carryOvers: [{ fromYear: year, toYear: year + 1, reason: 'Đổi việc giữa năm' }] });
    expect((await mcp.fail(tokens.alice, 'carry_over_goal', { id: goal.id, reason: 'again' })).code).toBe('goal_not_due');
  });
});

const trend = { name: 'Platform engineering', relevance: 'high', note: 'Teams build platforms.', sources: [{ url: 'https://example.org/r', title: 'Report', publishedOn: '2026-10-01' }] };

describe('assessments and recommendations', () => {
  it('lists and reads past assessments; accepts, dismisses, marks done and reopens recommendations; Bob reaches none', async () => {
    const saved = await mcp.ok(tokens.alice, 'save_assessment', {
      model: 'Test',
      role: 'Backend',
      summary: 'Vững backend.',
      domains: [{ name: 'Backend', level: 4, judgement: 'Tốt.', evidence: [] }],
      points: [{ type: 'gap', text: 'Kubernetes' }],
      trends: [trend],
      recommendations: [
        { kind: 'learn', title: 'Học Kubernetes', reason: 'Gap.', priority: 1, goal: { targetYear: year + 1, skillName: 'Kubernetes', skillLevel: 3 } },
        { kind: 'try', title: 'Viết blog', reason: 'Nhận diện.', priority: 3 },
      ],
    });
    const assessmentId = saved.id as string;
    expect(await mcp.ok(tokens.alice, 'list_assessments')).toMatchObject({ items: [{ id: assessmentId, role: 'Backend' }] });
    expect(await mcp.ok(tokens.alice, 'get_assessment', { id: assessmentId })).toMatchObject({ assessment: { id: assessmentId, trends: [{ name: 'Platform engineering' }] } });
    expect((await mcp.fail(tokens.bob, 'get_assessment', { id: assessmentId })).code).toBe('not_found');
    expect(await mcp.ok(tokens.bob, 'list_assessments')).toEqual({ items: [] });

    const recs = (await mcp.ok(tokens.alice, 'list_recommendations', { status: 'new' })).items as { id: string; title: string }[];
    const learn = recs.find((r) => r.title === 'Học Kubernetes')?.id ?? '';
    const blog = recs.find((r) => r.title === 'Viết blog')?.id ?? '';
    for (const [name, args] of [
      ['accept_recommendation', { id: learn }],
      ['dismiss_recommendation', { id: blog, reason: 'x' }],
      ['set_recommendation_status', { id: blog, status: 'done' }],
    ] as const) {
      expect((await mcp.fail(tokens.bob, name, args)).code, name).toBe('not_found');
    }

    const accepted = await mcp.ok(tokens.alice, 'accept_recommendation', { id: learn });
    expect(accepted).toMatchObject({ recommendation: { id: learn, status: 'accepted' }, goal: { kind: 'skill', skillName: 'Kubernetes', targetYear: year + 1 } });
    expect((await mcp.fail(tokens.alice, 'accept_recommendation', { id: learn })).code).toBe('already_accepted');

    expect((await mcp.fail(tokens.alice, 'dismiss_recommendation', { id: blog })).code).toBe('invalid_arguments');
    expect(await mcp.ok(tokens.alice, 'dismiss_recommendation', { id: blog, reason: 'Không thích viết' })).toMatchObject({ recommendation: { status: 'dismissed', dismissReason: 'Không thích viết' } });
    expect(await mcp.ok(tokens.alice, 'set_recommendation_status', { id: blog, status: 'new' })).toMatchObject({ recommendation: { status: 'new', dismissReason: null } });
    expect(await mcp.ok(tokens.alice, 'set_recommendation_status', { id: blog, status: 'done' })).toMatchObject({ recommendation: { status: 'done' } });
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/recommendations?status=done')).body).toMatchObject({ items: [{ id: blog }] });
  });
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const uploadPortrait = (cookie: string) => app.http().put('/api/art/portrait').set('Cookie', cookie).set('Origin', ORIGIN).set('Content-Type', 'image/png').send(PNG);
const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

describe('the portrait', () => {
  it('set_portrait_keep and delete_portrait act on the caller\'s own portrait only', async () => {
    expect((await uploadPortrait(alice.cookie)).status).toBe(204);
    expect((await uploadPortrait(bob.cookie)).status).toBe(204);
    expect(await mcp.ok(tokens.alice, 'set_portrait_keep', { keep: true })).toEqual({ keep: true });
    expect(await mcp.ok(tokens.alice, 'get_artwork_status')).toMatchObject({ portrait: { present: true, keep: true } });
    expect(await mcp.ok(tokens.bob, 'get_artwork_status')).toMatchObject({ portrait: { present: true, keep: false } });

    expect(await mcp.ok(tokens.bob, 'delete_portrait')).toEqual({ deleted: 'portrait' });
    expect(await mcp.ok(tokens.bob, 'get_artwork_status')).toMatchObject({ portrait: { present: false } });
    expect(await mcp.ok(tokens.alice, 'get_artwork_status')).toMatchObject({ portrait: { present: true } });

    await mcp.ok(tokens.alice, 'delete_portrait');
    expect(await mcp.ok(tokens.alice, 'get_artwork_status')).toMatchObject({ portrait: { present: false } });
    expect(await exists(new ArtFiles(app.config.artDir).portraitPath(alice.accountId))).toBe(false);
  });
});

describe('reminders', () => {
  it('get_reminders lists the banners due; dismiss_reminder closes one for the caller only', async () => {
    // The first day of a quarter: the banner of the quarter just ended shows.
    const quarterStart = new Date('2027-01-02T05:00:00Z');
    const due = await bannersFor(app.handle.db, alice.accountId, quarterStart);
    expect(due.length).toBeGreaterThan(0);
    const id = due[0]?.id ?? '';

    expect(await mcp.ok(tokens.alice, 'get_reminders')).toHaveProperty('items');
    expect(await mcp.ok(tokens.bob, 'dismiss_reminder', { id })).toEqual({ dismissed: id });
    expect((await bannersFor(app.handle.db, alice.accountId, quarterStart)).map((b) => b.id)).toContain(id);
    expect((await bannersFor(app.handle.db, bob.accountId, quarterStart)).map((b) => b.id)).not.toContain(id);

    await mcp.ok(tokens.alice, 'dismiss_reminder', { id });
    expect((await bannersFor(app.handle.db, alice.accountId, quarterStart)).map((b) => b.id)).not.toContain(id);
    expect((await mcp.fail(tokens.alice, 'dismiss_reminder', { id: 'drop-table' })).code).toBe('not_found');
  });
});
