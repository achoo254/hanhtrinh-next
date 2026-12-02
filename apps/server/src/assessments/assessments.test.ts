/**
 * Skill assessments end to end: the AI reads the context over MCP (no money unless asked), saves an assessment
 * (sources required, evidence must be this account's), the web lists it and turns a recommendation into a goal
 * whose progress the roadmap computes, a dismissed recommendation and its reason reach the next context, the
 * prompts walk the AI through, and another account sees none of it.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createToken } from '../mcp/personal-tokens';
import { apiRequest, startTestApp, type TestApp } from '../test-support';

let app: TestApp;
let alice: { accountId: string; cookie: string };
let bob: { accountId: string; cookie: string };
let aliceToken: string;
let bobToken: string;
let positionId: string;
let skillId: string;
let bobSkillId: string;

beforeAll(async () => {
  app = await startTestApp();
  alice = await app.signIn('alice');
  bob = await app.signIn('bob');
  aliceToken = (await createToken(app.handle.db, alice.accountId, { name: 'w', scope: 'read_write', money: true }, new Date())).token;
  bobToken = (await createToken(app.handle.db, bob.accountId, { name: 'w', scope: 'read_write' }, new Date())).token;
  const post = async (cookie: string, url: string, body: object): Promise<string> => {
    const res = await apiRequest(app, cookie, 'POST', url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return (res.body as { id: string }).id;
  };
  positionId = await post(alice.cookie, '/api/positions', { title: 'Backend engineer', company: 'A', startDate: '2020-01-01', endDate: null });
  skillId = await post(alice.cookie, '/api/skills', { name: 'Go', level: 2 });
  bobSkillId = await post(bob.cookie, '/api/skills', { name: 'Rust', level: 4 });
  await apiRequest(app, alice.cookie, 'PUT', '/api/income-years/2025', { netActual: 987654321 });
  await post(alice.cookie, '/api/goals', { horizon: 3, targetYear: 2028, title: 'Net cao', kind: 'income', incomeField: 'net', incomeThreshold: 1234567890 });
});
afterAll(async () => {
  await app.close();
});

let rpcId = 1;
async function tool(token: string, name: string, args: object): Promise<{ isError: boolean; data: Record<string, unknown>; text: string }> {
  const res = await app.http().post('/mcp').set('Authorization', `Bearer ${token}`).send({ jsonrpc: '2.0', id: rpcId++, method: 'tools/call', params: { name, arguments: args } });
  const result = (res.body as { result: { isError: boolean; content: { text: string }[] } }).result;
  const text = result.content[0]?.text ?? '';
  return { isError: result.isError, text, data: result.isError ? {} : (JSON.parse(text) as Record<string, unknown>) };
}

const trend = { name: 'Platform engineering', relevance: 'high', note: 'Teams build internal platforms.', sources: [{ url: 'https://example.org/report', title: 'Report 2026', publishedOn: '2026-10-01' }] };
const assessment = (over: object = {}) => ({
  model: 'Test model',
  role: 'Backend engineer',
  summary: 'Vững backend, cần hạ tầng.',
  domains: [
    { name: 'Backend', level: 4, judgement: 'Nhiều năm làm API.', evidence: [{ type: 'position', id: positionId }] },
    { name: 'Hạ tầng', level: 2, judgement: 'Ít kinh nghiệm.', evidence: [{ type: 'skill', id: skillId }] },
  ],
  points: [
    { type: 'strength', text: 'Thiết kế API', domain: 'Backend' },
    { type: 'gap', text: 'Kubernetes', domain: 'Hạ tầng' },
  ],
  trends: [trend],
  recommendations: [
    { kind: 'learn', title: 'Học Go tới mức 4', reason: 'Platform engineering dùng Go.', priority: 1, resources: [{ title: 'Go tour', url: 'https://go.dev/tour' }], goal: { targetYear: 2027, skillName: 'Go', skillLevel: 4, milestones: [{ title: 'Xong Go tour', dueOn: '2027-02-01' }] } },
    { kind: 'try', title: 'Viết blog kỹ thuật', reason: 'Tăng độ nhận diện.', priority: 3 },
  ],
  ...over,
});

describe('the context for the AI', () => {
  it('has the records and ids, and no amount unless asked', async () => {
    const plain = await tool(aliceToken, 'get_assessment_context', {});
    expect(plain.isError).toBe(false);
    expect(plain.text).not.toContain('987654321');
    expect(plain.text).not.toContain('1234567890');
    expect(plain.data).not.toHaveProperty('income');
    expect(JSON.stringify(plain.data.positions)).toContain(positionId);
    expect(plain.data.latestAssessment).toBeNull();

    const withIncome = await tool(aliceToken, 'get_assessment_context', { include_income: true });
    expect(withIncome.text).toContain('987654321');
    expect(withIncome.text).toContain('1234567890');

    // A token without the money permission is refused the amounts.
    const noMoney = (await createToken(app.handle.db, alice.accountId, { name: 'no-money', scope: 'read' }, new Date())).token;
    const refused = await tool(noMoney, 'get_assessment_context', { include_income: true });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('money_scope_required');
  });
});

describe('saving an assessment', () => {
  it('refuses a trend without a source and evidence that is not this account\'s', async () => {
    const noSource = await tool(aliceToken, 'save_assessment', assessment({ trends: [{ ...trend, sources: [] }] }));
    expect(noSource.isError).toBe(true);
    expect(noSource.text).toContain('invalid_arguments');
    const foreign = await tool(aliceToken, 'save_assessment', assessment({ domains: [{ name: 'Rust', level: 4, judgement: 'x', evidence: [{ type: 'skill', id: bobSkillId }] }] }));
    expect(foreign.isError).toBe(true);
    expect(foreign.text).toContain('unknown_evidence');
    expect(foreign.text).toContain(bobSkillId);
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/assessments')).body).toEqual({ items: [] });
  });

  it('saves, lists on the web, and stays out of another account\'s reach', async () => {
    const saved = await tool(aliceToken, 'save_assessment', assessment());
    expect(saved.isError, saved.text).toBe(false);
    expect(saved.data).toMatchObject({ recommendations: 2 });
    const id = String(saved.data.id);

    const list = (await apiRequest(app, alice.cookie, 'GET', '/api/assessments')).body as { items: { id: string; domains: { name: string; level: number }[] }[] };
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.domains.map((d) => [d.name, d.level])).toEqual([['Backend', 4], ['Hạ tầng', 2]]);
    const full = await apiRequest(app, alice.cookie, 'GET', `/api/assessments/${id}`);
    expect(full.body).toMatchObject({ role: 'Backend engineer', trends: [trend], recommendations: [{ title: 'Học Go tới mức 4', status: 'new', priority: 1 }, { title: 'Viết blog kỹ thuật' }] });

    expect((await apiRequest(app, bob.cookie, 'GET', `/api/assessments/${id}`)).status).toBe(404);
    expect((await apiRequest(app, bob.cookie, 'GET', '/api/assessments')).body).toEqual({ items: [] });
    expect((await tool(bobToken, 'get_assessment_context', {})).data.latestAssessment).toBeNull();
  });
});

describe('recommendations', () => {
  it('become a skill goal with its milestones, whose progress the roadmap computes', async () => {
    const { items } = (await apiRequest(app, alice.cookie, 'GET', '/api/recommendations?status=new')).body as { items: { id: string; title: string }[] };
    const learnGo = items.find((r) => r.title === 'Học Go tới mức 4');
    if (!learnGo) throw new Error('recommendation missing');
    const accepted = await apiRequest(app, alice.cookie, 'POST', `/api/recommendations/${learnGo.id}/accept`);
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    const goal = (accepted.body as { goal: { id: string; kind: string; skillName: string; skillLevel: number; progress: number; milestones: { title: string }[] } }).goal;
    expect(goal).toMatchObject({ kind: 'skill', skillName: 'Go', skillLevel: 4, progress: 0.5, milestones: [{ title: 'Xong Go tour' }] });
    expect(accepted.body).toMatchObject({ recommendation: { status: 'accepted', goalId: goal.id } });
    expect((await apiRequest(app, alice.cookie, 'POST', `/api/recommendations/${learnGo.id}/accept`)).status).toBe(409);
    expect((await apiRequest(app, bob.cookie, 'POST', `/api/recommendations/${learnGo.id}/accept`)).status).toBe(404);
  });

  it('need a reason to be dismissed, and the next context carries it', async () => {
    const { items } = (await apiRequest(app, alice.cookie, 'GET', '/api/recommendations?status=new')).body as { items: { id: string; title: string }[] };
    const blog = items.find((r) => r.title === 'Viết blog kỹ thuật');
    if (!blog) throw new Error('recommendation missing');
    expect((await apiRequest(app, alice.cookie, 'POST', `/api/recommendations/${blog.id}/dismiss`, {})).status).toBe(400);
    const dismissed = await apiRequest(app, alice.cookie, 'POST', `/api/recommendations/${blog.id}/dismiss`, { reason: 'Không thích viết' });
    expect(dismissed.body).toMatchObject({ status: 'dismissed', dismissReason: 'Không thích viết' });

    const context = await tool(aliceToken, 'get_assessment_context', {});
    expect(context.data.pastRecommendations).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Viết blog kỹ thuật', status: 'dismissed', dismissReason: 'Không thích viết' })]));
    expect(context.data.latestAssessment).toMatchObject({ role: 'Backend engineer' });

    expect((await apiRequest(app, alice.cookie, 'POST', `/api/recommendations/${blog.id}/reopen`)).body).toMatchObject({ status: 'new', dismissReason: null });
    expect((await apiRequest(app, alice.cookie, 'POST', `/api/recommendations/${blog.id}/done`)).body).toMatchObject({ status: 'done' });
    expect((await apiRequest(app, alice.cookie, 'GET', '/api/recommendations?status=bogus')).status).toBe(400);
  });

  it('a second assessment gives the radar two layers', async () => {
    await tool(aliceToken, 'save_assessment', assessment({ domains: [{ name: 'Backend', level: 4, judgement: 'Ổn định.', evidence: [] }, { name: 'Hạ tầng', level: 3, judgement: 'Tiến bộ.', evidence: [] }] }));
    const list = (await apiRequest(app, alice.cookie, 'GET', '/api/assessments')).body as { items: { domains: { level: number }[] }[] };
    expect(list.items.map((a) => a.domains.map((d) => d.level))).toEqual([[4, 3], [4, 2]]);
  });
});

describe('the prompts', () => {
  it('walk the AI through the steps, with an optional focus', async () => {
    const res = await app
      .http()
      .post('/mcp')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ jsonrpc: '2.0', id: rpcId++, method: 'prompts/get', params: { name: 'danh-gia-nang-luc', arguments: { focus: 'lên Staff' } } });
    const text = (res.body as { result: { messages: { content: { text: string } }[] } }).result.messages[0]?.content.text ?? '';
    for (const step of ['get_assessment_context', 'web search', 'save_assessment', 'lên Staff', '3–7']) expect(text).toContain(step);
  });
});
