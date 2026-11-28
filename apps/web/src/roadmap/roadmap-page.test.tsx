import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from '../account';
import { MONEY_VISIBLE_KEY, MoneyVisibilityProvider } from '../career/money-visibility';
import { daysBetween, PlanCards } from '../dashboard/plan-cards';
import { I18nProvider } from '../i18n';
import { RoadmapPage } from '../pages/roadmap-page';

type Handler = (body: unknown) => { readonly status?: number; readonly body?: unknown };

const ME = { signedIn: true, signInAvailable: true, name: 'Lan Anh', picture: null, email: 'lan@example.com' };

/** fetch answering `"METHOD /path"` routes; /api/me is signed in. Returns the mock. */
function mockApi(routes: Readonly<Record<string, Handler>>): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (path: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${path}`;
    const signedInMe: Handler = () => ({ body: ME });
    const handler = routes[key] ?? (key === 'GET /api/me' ? signedInMe : undefined);
    if (!handler) return new Response(JSON.stringify({ error: 'not-found' }), { status: 404 });
    const { status = 200, body = null } = handler(typeof init.body === 'string' ? JSON.parse(init.body) : undefined);
    return status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function show(page: ReactNode): void {
  render(
    <I18nProvider>
      <AccountProvider>
        <MoneyVisibilityProvider>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="*" element={page} />
            </Routes>
          </MemoryRouter>
        </MoneyVisibilityProvider>
      </AccountProvider>
    </I18nProvider>,
  );
}

const byDataId = (id: string, root: ParentNode = document): HTMLElement => {
  const element = root.querySelector<HTMLElement>(`[data-id="${id}"]`);
  if (!element) throw new Error(`no [data-id=${id}]`);
  return element;
};
const findDataId = (id: string): Promise<HTMLElement> => waitFor(() => byDataId(id));
/** The request bodies sent to `"METHOD /path"`. */
const sent = (fetchMock: ReturnType<typeof vi.fn>, key: string): unknown[] =>
  fetchMock.mock.calls.filter(([path, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${String(path)}` === key).map(([, init]) => JSON.parse(String((init as RequestInit).body)));

const YEAR = 2026;
const milestone = (id: string, status: string, overrides: object = {}) => ({ id, goalId: 'g-income', title: `Mốc ${id}`, dueOn: `${YEAR}-12-01`, status, note: null, ...overrides });
const GOALS = [
  {
    id: 'g-income',
    horizon: 1,
    targetYear: YEAR,
    kind: 'income',
    title: 'Net 400 triệu',
    description: null,
    incomeField: 'net',
    incomeThreshold: 400_000_000,
    positionTitle: null,
    skillName: null,
    skillLevel: null,
    milestones: [milestone('m1', 'todo'), milestone('m2', 'dropped')],
    carryOvers: [{ id: 'c1', fromYear: YEAR - 1, toYear: YEAR, reason: 'Đổi việc giữa năm' }],
    progress: 0.25,
    achieved: false,
    canCarryOver: true,
  },
  {
    id: 'g-lead',
    horizon: 3,
    targetYear: YEAR + 2,
    kind: 'position',
    title: 'Lên lead',
    description: 'Dẫn một nhóm nhỏ',
    incomeField: null,
    incomeThreshold: null,
    positionTitle: 'Tech Lead',
    skillName: null,
    skillLevel: null,
    milestones: [],
    carryOvers: [],
    progress: 1,
    achieved: true,
    canCarryOver: false,
  },
];
const PLAN = { today: `${YEAR}-11-28`, year: YEAR, thisYear: [GOALS[0]], upcoming: [{ ...milestone('m1', 'todo'), goalTitle: 'Net 400 triệu' }], goalCount: 2, achievedCount: 1 };

function roadmapRoutes(extra: Record<string, Handler> = {}): Record<string, Handler> {
  return { 'GET /api/goals': () => ({ body: { items: GOALS } }), 'GET /api/plan': () => ({ body: PLAN }), ...extra };
}

beforeEach(() => window.sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('roadmap page', () => {
  it('groups goals by horizon with progress, the reached badge, criterion and history', async () => {
    mockApi(roadmapRoutes());
    show(<RoadmapPage />);
    const oneYear = await findDataId('horizon-1');
    const threeYears = byDataId('horizon-3');
    expect(within(byDataId('horizon-5')).getByText('Chưa có mục tiêu nào ở tầm này.')).toBeTruthy();

    expect(within(oneYear).getByText('Tiến độ 25%')).toBeTruthy();
    expect(within(oneYear).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25');
    expect(within(oneYear).queryByText('Đã đạt')).toBeNull();
    expect(within(threeYears).getByText('Tiến độ 100%')).toBeTruthy();
    expect(within(threeYears).getByText('Đã đạt')).toBeTruthy();
    expect(within(threeYears).getByText(`Giữ vị trí «Tech Lead» trước hết năm ${YEAR + 2}`)).toBeTruthy();

    expect(byDataId('carry-history', oneYear).textContent).toContain(`${YEAR - 1} → ${YEAR}: Đổi việc giữa năm`);
    expect(within(oneYear).getByRole('button', { name: 'Dời sang năm sau' })).toBeTruthy();
    expect(within(threeYears).queryByRole('button', { name: 'Dời sang năm sau' })).toBeNull();
  });

  it('blurs the income threshold until amounts are revealed', async () => {
    mockApi(roadmapRoutes());
    show(<RoadmapPage />);
    const criterion = byDataId('goal-criterion', await findDataId('horizon-1'));
    expect(byDataId('money-hidden', criterion)).toBeTruthy();
    expect(criterion.textContent).toContain('đã ẩn');
    fireEvent.click(byDataId('money-toggle'));
    expect(criterion.textContent).toContain('400.000.000 ₫');
    expect(window.sessionStorage.getItem(MONEY_VISIBLE_KEY)).toBe('1');
  });

  it('marks a milestone done or drops it, then reloads the progress', async () => {
    const fetchMock = mockApi(
      roadmapRoutes({
        'PATCH /api/goals/g-income/milestones/m1': (body) => ({ body: milestone('m1', (body as { status: string }).status) }),
        'PATCH /api/goals/g-income/milestones/m2': () => ({ body: milestone('m2', 'todo') }),
      }),
    );
    show(<RoadmapPage />);
    await findDataId('horizon-1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Đã xong: Mốc m1' }));
    await waitFor(() => expect(sent(fetchMock, 'PATCH /api/goals/g-income/milestones/m1')).toEqual([{ status: 'done' }]));
    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục mốc Mốc m2' }));
    await waitFor(() => expect(sent(fetchMock, 'PATCH /api/goals/g-income/milestones/m2')).toEqual([{ status: 'todo' }]));
    // A dropped milestone cannot be ticked until restored.
    expect((screen.getByRole('checkbox', { name: 'Đã xong: Mốc m2' }) as HTMLInputElement).disabled).toBe(true);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => path === '/api/goals').length).toBeGreaterThanOrEqual(3));
  });

  it('asks for a reason before moving a goal to next year', async () => {
    const fetchMock = mockApi(roadmapRoutes({ 'POST /api/goals/g-income/carry-over': () => ({ body: { ...GOALS[0], targetYear: YEAR + 1 } }) }));
    show(<RoadmapPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dời sang năm sau' }));
    const dialog = screen.getByRole('dialog', { name: `Dời «Net 400 triệu» sang năm ${YEAR + 1}` });
    const reason = within(dialog).getByLabelText(/Lý do/);
    expect(document.activeElement).toBe(reason);

    fireEvent.click(within(dialog).getByRole('button', { name: `Dời sang ${YEAR + 1}` }));
    expect(within(dialog).getByText('Cần điền ô này.')).toBeTruthy();
    expect(sent(fetchMock, 'POST /api/goals/g-income/carry-over')).toEqual([]);

    fireEvent.change(reason, { target: { value: '  Bận dự án lớn ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: `Dời sang ${YEAR + 1}` }));
    await waitFor(() => expect(sent(fetchMock, 'POST /api/goals/g-income/carry-over')).toEqual([{ reason: 'Bận dự án lớn' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says why a carry-over was refused and closes on Escape', async () => {
    mockApi(roadmapRoutes({ 'POST /api/goals/g-income/carry-over': () => ({ status: 409, body: { error: 'goal-achieved' } }) }));
    show(<RoadmapPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dời sang năm sau' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Lý do/), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: `Dời sang ${YEAR + 1}` }));
    expect((await findDataId('carry-error')).textContent).toBe('Mục tiêu này đã đạt, không cần dời.');
    fireEvent.keyDown(within(dialog).getByLabelText(/Lý do/), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Dời sang năm sau' }));
  });

  it('adds an income goal with only that kind of criterion, the amount parsed', async () => {
    const fetchMock = mockApi(roadmapRoutes({ 'POST /api/goals': () => ({ status: 201, body: GOALS[0] }) }));
    show(<RoadmapPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm mục tiêu 3 năm' }));
    const form = byDataId('goal-form');
    expect((byDataId('goal-form-targetYear', form) as HTMLInputElement).value).toBe(String(YEAR + 2));
    fireEvent.change(byDataId('goal-form-title', form), { target: { value: 'Thu nhập 1 tỷ' } });
    fireEvent.change(byDataId('goal-form-incomeThreshold', form), { target: { value: '1 tỷ' } });
    fireEvent.change(byDataId('goal-form-incomeField', form), { target: { value: 'gross' } });
    fireEvent.click(byDataId('goal-form-save', form));
    await waitFor(() =>
      expect(sent(fetchMock, 'POST /api/goals')).toEqual([
        { horizon: 3, targetYear: YEAR + 2, title: 'Thu nhập 1 tỷ', description: null, kind: 'income', incomeField: 'gross', incomeThreshold: 1_000_000_000 },
      ]),
    );
  });

  it('switches the criterion fields with the kind and checks them before sending', async () => {
    const fetchMock = mockApi(roadmapRoutes());
    show(<RoadmapPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm mục tiêu 1 năm' }));
    const form = byDataId('goal-form');
    fireEvent.change(byDataId('goal-form-kind', form), { target: { value: 'skill' } });
    expect(form.querySelector('[data-id="goal-form-incomeThreshold"]')).toBeNull();
    fireEvent.change(byDataId('goal-form-title', form), { target: { value: 'Rust' } });
    fireEvent.click(byDataId('goal-form-save', form));
    expect((await findDataId('goal-form-skillName-error')).textContent).toBe('Cần điền ô này.');
    expect(sent(fetchMock, 'POST /api/goals')).toEqual([]);
  });
});

describe('dashboard plan cards', () => {
  it("show this year's goals with progress and the milestones due soon", async () => {
    mockApi({ 'GET /api/plan': () => ({ body: PLAN }) });
    show(<PlanCards />);
    const thisYear = await findDataId('plan-this-year');
    expect(within(thisYear).getByText('Kế hoạch năm nay')).toBeTruthy();
    expect(within(thisYear).getByText('Net 400 triệu')).toBeTruthy();
    expect(within(thisYear).getByText('Đã đạt 0/1 mục tiêu')).toBeTruthy();
    expect(within(thisYear).getByText('Tiến độ 25%')).toBeTruthy();
    const upcoming = byDataId('plan-upcoming');
    expect(within(upcoming).getByText('Mốc sắp tới (30 ngày)')).toBeTruthy();
    expect(byDataId('plan-milestone', upcoming).textContent).toContain('còn 3 ngày');
  });

  it('say when there is nothing planned', async () => {
    mockApi({ 'GET /api/plan': () => ({ body: { ...PLAN, thisYear: [], upcoming: [], goalCount: 0, achievedCount: 0 } }) });
    show(<PlanCards />);
    expect((await findDataId('plan-this-year')).textContent).toContain('Chưa có mục tiêu nào cho năm nay.');
    expect(byDataId('plan-add-goal').getAttribute('href')).toBe('/roadmap');
    expect(byDataId('plan-upcoming-empty').textContent).toBe('Không có mốc nào tới hạn trong 30 ngày tới.');
  });

  it('count whole days between dates', () => {
    expect(daysBetween('2026-11-28', '2026-12-01')).toBe(3);
    expect(daysBetween('2026-12-31', '2027-01-30')).toBe(30);
    expect(daysBetween('2026-11-28', '2026-11-28')).toBe(0);
  });
});
