/**
 * The "Năng lực" page: how to run an assessment when there is none; a full assessment (header, radar with the previous
 * layer, evidence chips, strengths and gaps, recommendations by priority, trends with sources); the recommendation
 * actions with their POST bodies; switching between assessments; the dashboard's new-recommendations card.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, dashboardRoutes, findDataId, mockApi, show, type Handler } from '../career-page-test-support';
import { HomePage } from '../pages/home-page';
import { AssessmentPage } from '../pages/assessment-page';
import { readAssessment } from './assessment-api';
import { buildRadar, levelChange, previousLevels, wrapLabel } from './radar-model';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ID_NEW = '11111111-1111-4111-8111-111111111111';
const ID_OLD = '22222222-2222-4222-8222-222222222222';
const POSITION_ID = '33333333-3333-4333-8333-333333333333';
const SKILL_ID = '44444444-4444-4444-8444-444444444444';

const DOMAINS_NEW = [
  { name: 'Backend', level: 4, judgement: 'Vững Go và Postgres.', evidence: [{ type: 'position', id: POSITION_ID }] },
  { name: 'Hạ tầng', level: 3, judgement: 'Đã tự vận hành máy chủ.', evidence: [{ type: 'skill', id: SKILL_ID }] },
  { name: 'Lãnh đạo nhóm', level: 2, judgement: 'Mới dẫn hai người.', evidence: [] },
];
const DOMAINS_OLD = [
  { name: 'backend', level: 3, judgement: 'Khá.', evidence: [] },
  { name: 'Hạ tầng', level: 2, judgement: 'Cơ bản.', evidence: [] },
  { name: 'Frontend', level: 2, judgement: 'Ít.', evidence: [] },
];

const head = (id: string, createdAt: string, role: string, domains: unknown) => ({ id, createdAt, model: 'Claude Opus', role, summary: `Tóm tắt ${role}`, domains });
const HEAD_NEW = head(ID_NEW, '2026-11-20T03:00:00.000Z', 'Backend engineer', DOMAINS_NEW);
const HEAD_OLD = head(ID_OLD, '2026-05-10T03:00:00.000Z', 'Kỹ sư phần mềm', DOMAINS_OLD);

const rec = (id: string, priority: number, extra: Record<string, unknown> = {}) => ({
  id,
  assessmentId: ID_NEW,
  kind: 'learn',
  title: `Đề xuất ${id}`,
  reason: `Lý do ${id}`,
  priority,
  resources: [],
  goalSuggestion: null,
  status: 'new',
  dismissReason: null,
  goalId: null,
  updatedAt: '2026-11-20T03:00:00.000Z',
  ...extra,
});

const FULL_NEW = {
  ...HEAD_NEW,
  points: [
    { type: 'strength', text: 'Viết API gọn.', domain: 'Backend', evidence: [{ type: 'position', id: POSITION_ID }] },
    { type: 'gap', text: 'Chưa có chứng chỉ cloud.' },
  ],
  trends: [
    {
      name: 'Platform engineering',
      relevance: 'high',
      note: 'Nhiều công ty gom hạ tầng thành nền tảng nội bộ.',
      sources: [{ url: 'https://example.com/platform', title: 'State of Platform 2026', publishedOn: '2026-10-01' }],
    },
  ],
  recommendations: [
    rec('rec-3', 3, { kind: 'try', status: 'dismissed', dismissReason: 'Không hợp lúc này' }),
    rec('rec-1', 1, { resources: [{ title: 'Khoá Kubernetes', url: 'https://example.com/k8s' }] }),
    rec('rec-2', 2, { kind: 'change' }),
  ],
};
const FULL_OLD = { ...HEAD_OLD, points: [{ type: 'gap', text: 'Ít kinh nghiệm hạ tầng.' }], trends: FULL_NEW.trends, recommendations: [] };

const GOAL = {
  id: 'goal-1',
  horizon: 1,
  targetYear: 2027,
  kind: 'other',
  title: 'Đề xuất rec-1',
  description: null,
  incomeField: null,
  incomeThreshold: null,
  positionTitle: null,
  skillName: null,
  skillLevel: null,
  unreadable: false,
  milestones: [],
  carryOvers: [],
  progress: 0,
  achieved: false,
  canCarryOver: false,
};

function assessmentRoutes(extra: Readonly<Record<string, Handler>> = {}): Record<string, Handler> {
  return {
    'GET /api/assessments': () => ({ body: { items: [HEAD_NEW, HEAD_OLD] } }),
    [`GET /api/assessments/${ID_NEW}`]: () => ({ body: FULL_NEW }),
    [`GET /api/assessments/${ID_OLD}`]: () => ({ body: FULL_OLD }),
    ...extra,
  };
}

const cards = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-id="recommendation"]')];
const cardOf = (id: string): HTMLElement => {
  const card = cards().find((c) => c.textContent?.includes(`Đề xuất ${id}`));
  if (!card) throw new Error(`no card ${id}`);
  return card;
};
const inCard = (card: HTMLElement, dataId: string): HTMLElement => {
  const element = card.querySelector<HTMLElement>(`[data-id="${dataId}"]`);
  if (!element) throw new Error(`no [data-id=${dataId}] in card`);
  return element;
};
const posted = (fetchMock: ReturnType<typeof vi.fn>, path: string): unknown[] =>
  fetchMock.mock.calls
    .filter(([p, init]) => p === path && (init as RequestInit | undefined)?.method === 'POST')
    .map(([, init]) => {
      const body = (init as RequestInit).body;
      return typeof body === 'string' ? JSON.parse(body) : undefined;
    });

describe('assessment page, no assessment yet', () => {
  it('explains the feature, the money rule and how to run it, with the prompt to copy', async () => {
    mockApi({ 'GET /api/assessments': () => ({ body: { items: [] } }) });
    show('/assessment', <AssessmentPage />);
    const empty = await findDataId('assessment-empty');
    expect(empty.textContent).toContain('không tự gọi AI');
    expect(byDataId('assessment-empty-money').textContent).toContain('trừ khi bạn bảo');
    expect(byDataId('assessment-connect-ai').getAttribute('href')).toBe('/connect-ai');
    expect(byDataId('assessment-prompt').textContent).toBe('danh-gia-nang-luc');
    expect(byDataId('assessment-prompt-en').textContent).toContain('skill-review');
    expect(byDataId('nav-assessment').getAttribute('aria-current')).toBe('page');

    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    fireEvent.click(byDataId('copy-prompt'));
    await waitFor(() => expect(byDataId('copy-prompt-status').textContent).toBe('Đã chép.'));
    expect(writeText).toHaveBeenCalledWith('danh-gia-nang-luc');
  });
});

describe('assessment page, with assessments', () => {
  it('shows the latest: header, radar with the previous layer, evidence, points, recommendations by priority, trends', async () => {
    const fetchMock = mockApi(assessmentRoutes());
    show('/assessment', <AssessmentPage />);
    expect((await findDataId('assessment-role')).textContent).toBe('Backend engineer');
    expect(fetchMock.mock.calls.some(([p]) => p === `/api/assessments/${ID_NEW}`)).toBe(true);
    expect(byDataId('assessment-model').textContent).toBe('AI tự khai: Claude Opus');
    expect(byDataId('assessment-summary').textContent).toBe('Tóm tắt Backend engineer');

    const image = byDataId('assessment-chart-image');
    expect(image.getAttribute('role')).toBe('img');
    expect(image.getAttribute('aria-label')).toContain('Backend 4/5');
    expect(image.getAttribute('aria-label')).toContain('Lần trước: Backend 3/5, Hạ tầng 2/5.');
    expect(byDataId('radar-svg').tagName.toLowerCase()).toBe('svg');
    expect(byDataId('radar-current').querySelectorAll('circle')).toHaveLength(3);
    expect(byDataId('radar-previous').querySelectorAll('circle')).toHaveLength(2);
    expect(byDataId('assessment-legend-previous').textContent).toContain('Lần trước');
    const rows = [...byDataId('domain-levels').querySelectorAll<HTMLElement>('[data-id="domain-level"]')];
    expect(rows.map((r) => [r.querySelector('.domain-level-name')?.textContent, inCard(r, 'domain-level-value').textContent, inCard(r, 'level-change').textContent])).toEqual([
      ['Backend', 'Mức 4/5 · Giỏi', '▲+1 so với lần trước'],
      ['Hạ tầng', 'Mức 3/5 · Khá', '▲+1 so với lần trước'],
      ['Lãnh đạo nhóm', 'Mức 2/5 · Cơ bản', 'Mảng mới'],
    ]);
    expect(rows[0]?.querySelector('a')?.getAttribute('href')).toBe('#assessment-domain-1');
    expect(document.getElementById('assessment-domain-1')?.textContent).toContain('Backend');
    expect(byDataId('stat-average').textContent).toBe('3/5');
    expect(byDataId('stat-strongest').textContent).toBe('Backend · 4/5');
    expect(byDataId('stat-weakest').textContent).toBe('Lãnh đạo nhóm · 2/5');
    expect(byDataId('stat-change').textContent).toBe('2 tăng · 0 giảm · 0 giữ');
    fireEvent.mouseEnter(rows[0]?.querySelector('a') as HTMLElement);
    expect(byDataId('radar-tooltip').textContent).toContain('Lần trước: 3/5');
    fireEvent.mouseLeave(rows[0]?.querySelector('a') as HTMLElement);
    expect(document.querySelector('[data-id="radar-tooltip"]')).toBeNull();

    const chips = [...byDataId('assessment-domains').querySelectorAll<HTMLAnchorElement>('[data-id^="evidence-"]')].map((a) => [a.textContent, a.getAttribute('href')]);
    expect(chips).toEqual([
      ['Công việc', '/positions'],
      ['Kỹ năng', '/skills'],
    ]);
    expect(byDataId('assessment-strengths').textContent).toContain('Viết API gọn.');
    expect(byDataId('assessment-gaps').textContent).toContain('Chưa có chứng chỉ cloud.');

    expect(cards().map((c) => c.querySelector('h3')?.textContent)).toEqual(['Đề xuất rec-1', 'Đề xuất rec-2', 'Đề xuất rec-3']);
    const resource = inCard(cardOf('rec-1'), 'recommendation-resource');
    expect(resource.getAttribute('href')).toBe('https://example.com/k8s');
    expect(resource.getAttribute('target')).toBe('_blank');
    expect(resource.getAttribute('rel')).toBe('noopener noreferrer');
    expect(inCard(cardOf('rec-3'), 'recommendation-dismiss-reason').textContent).toBe('Lý do bỏ qua: Không hợp lúc này');
    expect(inCard(cardOf('rec-3'), 'recommendation-reopen')).toBeTruthy();

    const trend = byDataId('assessment-trends');
    expect(trend.textContent).toContain('Platform engineering');
    expect(byDataId('trend-relevance').textContent).toBe('Liên quan nhiều');
    const source = byDataId('trend-source-link');
    expect(source.getAttribute('href')).toBe('https://example.com/platform');
    expect(source.getAttribute('rel')).toBe('noopener noreferrer');
    expect(byDataId('trend-source').textContent).toContain('1/10/2026');
    expect(byDataId('assessment-trends-disclaimer').textContent).toContain('nhận định của AI vào thời điểm đánh giá');
  });

  it('loads the chosen assessment from the history, without a previous layer for the oldest', async () => {
    const fetchMock = mockApi(assessmentRoutes());
    show('/assessment', <AssessmentPage />);
    await findDataId('assessment-role');
    const items = [...document.querySelectorAll<HTMLElement>('[data-id="assessment-history-item"]')];
    expect(items).toHaveLength(2);
    expect(items[0]?.getAttribute('aria-current')).toBe('true');
    fireEvent.click(items[1] as HTMLElement);
    await waitFor(() => expect(byDataId('assessment-role').textContent).toBe('Kỹ sư phần mềm'));
    expect(fetchMock.mock.calls.some(([p]) => p === `/api/assessments/${ID_OLD}`)).toBe(true);
    expect(document.querySelector('[data-id="radar-previous"]')).toBeNull();
    expect(document.querySelector('[data-id="assessment-legend-previous"]')).toBeNull();
    expect(byDataId('assessment-gaps').textContent).toContain('Ít kinh nghiệm hạ tầng.');
  });

  it('turns a recommendation into a goal and links to the roadmap; a second time says it already has one', async () => {
    let accepted = false;
    const fetchMock = mockApi(
      assessmentRoutes({
        'POST /api/recommendations/rec-1/accept': () => {
          if (accepted) return { status: 409, body: { error: 'already-accepted' } };
          accepted = true;
          return { status: 201, body: { recommendation: rec('rec-1', 1, { status: 'accepted', goalId: 'goal-1' }), goal: GOAL } };
        },
        'POST /api/recommendations/rec-2/accept': () => ({ status: 409, body: { error: 'already-accepted' } }),
      }),
    );
    show('/assessment', <AssessmentPage />);
    await findDataId('assessment-role');
    fireEvent.click(inCard(cardOf('rec-1'), 'recommendation-accept'));
    const done = await waitFor(() => inCard(cardOf('rec-1'), 'recommendation-accepted'));
    expect(done.textContent).toContain('Đã tạo mục tiêu «Đề xuất rec-1»');
    expect(inCard(cardOf('rec-1'), 'recommendation-open-roadmap').getAttribute('href')).toBe('/roadmap');
    expect(inCard(cardOf('rec-1'), 'recommendation-status').textContent).toBe('Đã thành mục tiêu');
    expect(cardOf('rec-1').querySelector('[data-id="recommendation-accept"]')).toBeNull();
    expect(posted(fetchMock, '/api/recommendations/rec-1/accept')).toEqual([undefined]);

    fireEvent.click(inCard(cardOf('rec-2'), 'recommendation-accept'));
    expect((await waitFor(() => inCard(cardOf('rec-2'), 'recommendation-error'))).textContent).toBe('Đề xuất này đã có mục tiêu trong lộ trình rồi.');
    expect(inCard(cardOf('rec-2'), 'recommendation-status').textContent).toBe('Mới');
  });

  it('dismisses only with a reason, posting it, and shows the reason on the card', async () => {
    const fetchMock = mockApi(
      assessmentRoutes({
        'POST /api/recommendations/rec-2/dismiss': (body) => {
          const reason = (body as { reason: string }).reason;
          return { body: rec('rec-2', 2, { kind: 'change', status: 'dismissed', dismissReason: reason }) };
        },
      }),
    );
    show('/assessment', <AssessmentPage />);
    await findDataId('assessment-role');
    fireEvent.click(inCard(cardOf('rec-2'), 'recommendation-dismiss'));
    const form = await waitFor(() => inCard(cardOf('rec-2'), 'dismiss-form'));
    fireEvent.submit(form);
    expect((await waitFor(() => inCard(cardOf('rec-2'), 'dismiss-form-reason-error'))).textContent).toBe('Cần điền ô này.');
    expect(posted(fetchMock, '/api/recommendations/rec-2/dismiss')).toEqual([]);

    fireEvent.change(inCard(cardOf('rec-2'), 'dismiss-form-reason'), { target: { value: '  Đang bận dự án khác  ' } });
    fireEvent.submit(inCard(cardOf('rec-2'), 'dismiss-form'));
    await waitFor(() => expect(inCard(cardOf('rec-2'), 'recommendation-dismiss-reason').textContent).toBe('Lý do bỏ qua: Đang bận dự án khác'));
    expect(posted(fetchMock, '/api/recommendations/rec-2/dismiss')).toEqual([{ reason: 'Đang bận dự án khác' }]);
    expect(inCard(cardOf('rec-2'), 'recommendation-status').textContent).toBe('Đã bỏ qua');
    expect(cardOf('rec-2').querySelector('[data-id="dismiss-form"]')).toBeNull();
  });

  it('marks done, then reopens', async () => {
    const fetchMock = mockApi(
      assessmentRoutes({
        'POST /api/recommendations/rec-2/done': () => ({ body: rec('rec-2', 2, { kind: 'change', status: 'done' }) }),
        'POST /api/recommendations/rec-2/reopen': () => ({ body: rec('rec-2', 2, { kind: 'change' }) }),
        'POST /api/recommendations/rec-3/reopen': () => ({ body: rec('rec-3', 3, { kind: 'try' }) }),
      }),
    );
    show('/assessment', <AssessmentPage />);
    await findDataId('assessment-role');
    fireEvent.click(inCard(cardOf('rec-2'), 'recommendation-done'));
    await waitFor(() => expect(inCard(cardOf('rec-2'), 'recommendation-status').textContent).toBe('Đã làm xong'));
    fireEvent.click(inCard(cardOf('rec-2'), 'recommendation-reopen'));
    await waitFor(() => expect(inCard(cardOf('rec-2'), 'recommendation-status').textContent).toBe('Mới'));
    expect(posted(fetchMock, '/api/recommendations/rec-2/done')).toEqual([undefined]);
    expect(posted(fetchMock, '/api/recommendations/rec-2/reopen')).toEqual([undefined]);

    fireEvent.click(inCard(cardOf('rec-3'), 'recommendation-reopen'));
    await waitFor(() => expect(cardOf('rec-3').querySelector('[data-id="recommendation-dismiss-reason"]')).toBeNull());
    expect(inCard(cardOf('rec-3'), 'recommendation-accept')).toBeTruthy();
  });

  it('lists the levels without a radar for fewer than three domains', async () => {
    const two = head(ID_NEW, '2026-11-20T03:00:00.000Z', 'Backend engineer', DOMAINS_NEW.slice(0, 2));
    mockApi({
      'GET /api/assessments': () => ({ body: { items: [two, HEAD_OLD] } }),
      [`GET /api/assessments/${ID_NEW}`]: () => ({ body: { ...FULL_NEW, domains: DOMAINS_NEW.slice(0, 2) } }),
    });
    show('/assessment', <AssessmentPage />);
    await findDataId('domain-levels');
    expect(document.querySelector('[data-id="radar-svg"]')).toBeNull();
    expect(document.querySelectorAll('[data-id="domain-level"]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-id="level-change"]')).toHaveLength(2);
  });
});

describe('assessment readers and radar model', () => {
  it('refuses a malformed assessment', () => {
    expect(() => readAssessment({ ...FULL_NEW, domains: [{ name: 'X', level: 9, judgement: 'x', evidence: [] }] })).toThrow('malformed');
    expect(() => readAssessment({ ...FULL_NEW, trends: [{ ...FULL_NEW.trends[0], relevance: 'huge' }] })).toThrow('malformed');
  });

  it('overlays only the domains shared by name, case-insensitively', () => {
    const previous = previousLevels(DOMAINS_NEW, DOMAINS_OLD);
    expect(previous && [...previous]).toEqual([
      ['Backend', 3],
      ['Hạ tầng', 2],
    ]);
    expect(previousLevels(DOMAINS_NEW, [{ name: 'Design', level: 3 }])).toBeNull();
    const model = buildRadar(DOMAINS_NEW, previous);
    expect(model.rings).toHaveLength(5);
    expect(model.current.vertices).toHaveLength(3);
    expect(model.previous?.vertices).toHaveLength(2);
    // Level 4 of 5 on the first axis, straight up from the centre (300, 230) with a radius of 150.
    expect(model.current.vertices[0]).toEqual({ x: 300, y: 110 });
    expect(wrapLabel('Kiểm soát nội bộ và quy trình')).toEqual(['Kiểm soát nội bộ', 'và quy trình']);
    expect(wrapLabel('Phát triển phần mềm và sản phẩm với AI')).toEqual(['Phát triển phần', 'mềm và sản phẩm…']);
    expect(levelChange(4, 3, true)).toEqual({ kind: 'up', by: 1 });
    expect(levelChange(2, undefined, true)).toEqual({ kind: 'new' });
    expect(levelChange(2, undefined, false)).toBeNull();
  });
});

describe('dashboard new-recommendations card', () => {
  const summary = { incomeSeries: [], salarySteps: [], skillCount: 1 };

  it('shows the count of new recommendations, linking to /assessment', async () => {
    mockApi({
      ...dashboardRoutes(summary),
      'GET /api/recommendations?status=new': () => ({ body: { items: [rec('a', 1), rec('b', 2)] } }),
    });
    show('/', <HomePage />);
    const card = await findDataId('new-recommendations');
    expect(byDataId('new-recommendations-count').textContent).toBe('2 đề xuất từ bản đánh giá năng lực đang chờ bạn xem.');
    expect(byDataId('new-recommendations-open').getAttribute('href')).toBe('/assessment');
    expect(card).toBeTruthy();
  });

  it('is hidden when there are none, and when the call fails the dashboard still shows', async () => {
    mockApi({ ...dashboardRoutes(summary), 'GET /api/recommendations?status=new': () => ({ body: { items: [] } }) });
    show('/', <HomePage />);
    await findDataId('dashboard-top');
    await waitFor(() => expect(document.querySelector('[data-id="dashboard-plan"]')).not.toBeNull());
    expect(document.querySelector('[data-id="new-recommendations"]')).toBeNull();
    cleanup();

    const fetchMock = mockApi({ ...dashboardRoutes(summary), 'GET /api/recommendations?status=new': () => ({ status: 500, body: { error: 'generic' } }) });
    show('/', <HomePage />);
    await findDataId('dashboard-top');
    await waitFor(() => expect(fetchMock.mock.calls.some(([p]) => p === '/api/recommendations?status=new')).toBe(true));
    expect(document.querySelector('[data-id="new-recommendations"]')).toBeNull();
    expect(document.querySelector('[data-id="load-error"]')?.closest('[data-id="new-recommendations"]') ?? null).toBeNull();
  });
});
