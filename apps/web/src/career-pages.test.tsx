import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from './account';
import { MONEY_VISIBLE_KEY, MoneyVisibilityProvider } from './career/money-visibility';
import { I18nProvider } from './i18n';
import { Layout } from './layout';
import { HomePage } from './pages/home-page';
import { IncomePage } from './pages/income-page';
import { SkillsPage } from './pages/records-pages';
import { SalaryPage } from './pages/salary-page';

type Handler = (body: unknown) => { readonly status?: number; readonly body?: unknown };

const ME = { signedIn: true, signInAvailable: true, name: 'Lan Anh', picture: null, email: 'lan@example.com' };
const EMPTY_SUMMARY = { incomeSeries: [], salarySteps: [], skillCount: 0 };

/** fetch answering `"METHOD /path"` routes (JSON in, JSON out); /api/me is signed in unless given. Returns the mock. */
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

function show(path: string, page: ReactNode): void {
  render(
    <I18nProvider>
      <AccountProvider>
        <MoneyVisibilityProvider>
          <MemoryRouter initialEntries={[path]}>
            <Layout>
              <Routes>
                <Route path="*" element={page} />
              </Routes>
            </Layout>
          </MemoryRouter>
        </MoneyVisibilityProvider>
      </AccountProvider>
    </I18nProvider>,
  );
}

const byDataId = (id: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-id="${id}"]`);
  if (!element) throw new Error(`no [data-id=${id}]`);
  return element;
};
const findDataId = (id: string): Promise<HTMLElement> => waitFor(() => byDataId(id));

const amounts = (net: number | null) => ({ gross: null, net, bonus: null, side: null });

function dashboardRoutes(summary: unknown): Record<string, Handler> {
  return {
    'GET /api/summary': () => ({ body: summary }),
    'GET /api/positions': () => ({ body: { items: [] } }),
    'GET /api/skills': () => ({ body: { items: [] } }),
    'GET /api/journal': () => ({ body: { items: [] } }),
  };
}

beforeEach(() => window.sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('dashboard', () => {
  it('offers the two first-run paths when nothing is recorded', async () => {
    mockApi(dashboardRoutes(EMPTY_SUMMARY));
    show('/', <HomePage />);
    await findDataId('empty-state');
    expect(byDataId('empty-form-cta').getAttribute('href')).toBe('/positions');
    expect(byDataId('empty-ai-cta').getAttribute('href')).toBe('/connect-ai');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Chào Lan Anh');
    expect(document.querySelector('[data-id=income-chart]')).toBeNull();
  });

  it('draws a chart point per year from the summary, estimated ones hollow', async () => {
    const year = new Date().getFullYear();
    mockApi(
      dashboardRoutes({
        incomeSeries: [
          { year: year - 1, estimated: true, actual: amounts(300_000_000), target: amounts(320_000_000) },
          { year, estimated: false, actual: amounts(150_000_000), target: amounts(400_000_000) },
        ],
        salarySteps: [{ id: 'a', effectiveOn: `${year - 1}-03-01`, monthlySalary: 25_000_000, reason: 'joined', positionId: null, estimated: false }],
        skillCount: 4,
      }),
    );
    show('/', <HomePage />);
    await findDataId('income-chart-svg');
    expect(document.querySelectorAll('[data-id^="chart-point-actual-"]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-id^="chart-point-target-"]')).toHaveLength(2);
    expect(byDataId(`chart-point-actual-${year - 1}`).getAttribute('class')).toContain('chart-point-estimated');
    expect(document.querySelectorAll('[data-id^="chart-point-salary-"]')).toHaveLength(1);
    expect(byDataId('this-year-progress').textContent).toContain('Đạt 38% mục tiêu');
    expect(byDataId('this-year-skills').textContent).toContain('4 kỹ năng');
  });

  it('blurs money until revealed, hides it from screen readers, and remembers the choice for the session only', async () => {
    const year = new Date().getFullYear();
    mockApi(dashboardRoutes({ incomeSeries: [{ year, estimated: false, actual: amounts(150_000_000), target: amounts(400_000_000) }], salarySteps: [], skillCount: 0 }));
    show('/', <HomePage />);
    const actual = await findDataId('this-year-actual');
    const hidden = within(actual).getByText('150.000.000 ₫');
    expect(hidden.getAttribute('aria-hidden')).toBe('true');
    expect(hidden.className).toContain('money-blur');
    expect(within(actual).getByText('đã ẩn')).not.toBeNull();
    // The screen-reader table says "hidden" too: its digits sit inside aria-hidden.
    const table = byDataId('income-chart-table');
    expect(within(table).getByText('150.000.000 ₫').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(within(table).getAllByText('đã ẩn')).toHaveLength(2);

    fireEvent.click(byDataId('money-toggle'));
    expect(within(actual).getByText('150.000.000 ₫').closest('[aria-hidden]')).toBeNull();
    expect(within(actual).queryByText('đã ẩn')).toBeNull();
    expect(window.sessionStorage.getItem(MONEY_VISIBLE_KEY)).toBe('1');
    expect(window.localStorage.getItem(MONEY_VISIBLE_KEY)).toBeNull();
    expect(byDataId('money-toggle').textContent).toBe('Ẩn số tiền');

    fireEvent.click(byDataId('money-toggle'));
    expect(window.sessionStorage.getItem(MONEY_VISIBLE_KEY)).toBeNull();
    expect(within(actual).getByText('đã ẩn')).not.toBeNull();
  });

  it('asks a signed-out visitor to sign in instead of loading data', async () => {
    const fetchMock = mockApi({ 'GET /api/me': () => ({ body: { ...ME, signedIn: false, name: null, email: null } }) });
    show('/income', <IncomePage />);
    await findDataId('sign-in-gate');
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/me']);
  });
});

describe('forms', () => {
  it('adds a skill: checks the form, posts it, shows it after the reload', async () => {
    const saved: unknown[] = [];
    const fetchMock = mockApi({
      'GET /api/skills': () => ({ body: { items: saved } }),
      'POST /api/skills': (body) => {
        const item = { id: '11111111-1111-4111-8111-111111111111', ...(body as object) };
        saved.push(item);
        return { status: 201, body: item };
      },
    });
    show('/skills', <SkillsPage />);
    fireEvent.click(await findDataId('skill-add'));

    // Empty name: refused here, nothing sent, the error tied to the field.
    fireEvent.click(byDataId('skill-form-save'));
    const nameInput = byDataId('skill-form-name');
    expect(nameInput.getAttribute('aria-invalid')).toBe('true');
    expect(nameInput.getAttribute('aria-describedby')).toContain(byDataId('skill-form-name-error').id);
    expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toBe(false);

    fireEvent.change(nameInput, { target: { value: '  TypeScript ' } });
    fireEvent.change(byDataId('skill-form-startedYear'), { target: { value: '2019' } });
    fireEvent.change(byDataId('skill-form-level'), { target: { value: '4' } });
    fireEvent.click(byDataId('skill-form-save'));

    await waitFor(() => expect(document.querySelectorAll('[data-id=skill-item]')).toHaveLength(1));
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ name: 'TypeScript', startedYear: 2019, level: 4 });
    expect(byDataId('skill-item').textContent).toContain('TypeScript');
    expect(byDataId('skill-item').textContent).toContain('Mức 4/5: Giỏi');
    expect(document.querySelector('[data-id=skill-form]')).toBeNull();
  });

  it('turns a rate limit, a record cap and a refused field into words', async () => {
    let answer: { status: number; body: unknown } = { status: 429, body: { error: 'too-many-writes' } };
    mockApi({ 'GET /api/skills': () => ({ body: { items: [] } }), 'POST /api/skills': () => answer });
    show('/skills', <SkillsPage />);
    fireEvent.click(await findDataId('skill-add'));
    fireEvent.change(byDataId('skill-form-name'), { target: { value: 'Go' } });

    fireEvent.click(byDataId('skill-form-save'));
    expect((await findDataId('skill-form-error')).textContent).toBe('Bạn ghi hơi nhanh. Chờ một lát rồi thử lại.');

    answer = { status: 409, body: { error: 'too-many-records', limit: 500 } };
    fireEvent.click(byDataId('skill-form-save'));
    await waitFor(() => expect(byDataId('skill-form-error').textContent).toContain('Đã đủ 500 mục'));

    answer = { status: 400, body: { error: 'invalid-input', field: 'level' } };
    fireEvent.click(byDataId('skill-form-save'));
    await waitFor(() => expect(byDataId('skill-form-level').getAttribute('aria-invalid')).toBe('true'));
    expect(byDataId('skill-form-error').textContent).toBe('Có ô chưa hợp lệ. Kiểm tra lại rồi lưu.');
  });

  it('reads typed money in an income year and sends whole đồng, only what was typed', async () => {
    const puts: unknown[] = [];
    mockApi({
      'GET /api/income-years': () => ({ body: { items: [] } }),
      'PUT /api/income-years/2023': (body) => {
        puts.push(body);
        return { body: { year: 2023, estimated: false, grossActual: null, grossTarget: null, netActual: 420_000_000, netTarget: null, bonusActual: null, bonusTarget: null, sideActual: null, sideTarget: null } };
      },
    });
    show('/income', <IncomePage />);
    fireEvent.click(await findDataId('income-add'));
    fireEvent.change(byDataId('income-form-year'), { target: { value: '2023' } });
    fireEvent.change(byDataId('income-form-bonusActual'), { target: { value: '35 ngàn tỷ' } });
    fireEvent.change(byDataId('income-form-netActual'), { target: { value: '420tr' } });
    fireEvent.blur(byDataId('income-form-netActual'));
    expect((byDataId('income-form-netActual') as HTMLInputElement).value).toBe('420.000.000');

    fireEvent.click(byDataId('income-form-save'));
    expect(byDataId('income-form-bonusActual-error').textContent).toContain('Số tiền chưa đúng');
    expect(puts).toHaveLength(0);

    fireEvent.change(byDataId('income-form-bonusActual'), { target: { value: '1,2 tỷ' } });
    fireEvent.click(byDataId('income-form-save'));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ netActual: 420_000_000, bonusActual: 1_200_000_000, estimated: false });
  });
});

describe('unreadable amounts', () => {
  it('shows "không đọc được" for an amount the server could not decrypt, and keeps it when edited blank', async () => {
    const patches: unknown[] = [];
    const change = { id: '22222222-2222-4222-8222-222222222222', effectiveOn: '2021-04-01', monthlySalary: null, reason: 'raise', note: null, positionId: null, estimated: false, unreadable: true };
    mockApi({
      'GET /api/salary-changes': () => ({ body: { items: [change] } }),
      'GET /api/positions': () => ({ body: { items: [] } }),
      [`PATCH /api/salary-changes/${change.id}`]: (body) => {
        patches.push(body);
        return { body: change };
      },
    });
    show('/salary', <SalaryPage />);
    const item = await findDataId('salary-item');
    expect(within(item).getByText('không đọc được')).not.toBeNull();

    fireEvent.click(within(item).getByRole('button', { name: /^Sửa/ }));
    expect(screen.getByText('Có khoản tiền không đọc được. Nhập lại khoản đó rồi lưu để sửa.')).not.toBeNull();
    fireEvent.click(byDataId('salary-form-save'));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).not.toHaveProperty('monthlySalary');
  });

  it('marks an income year with an unreadable amount instead of failing the list', async () => {
    mockApi({
      'GET /api/income-years': () => ({
        body: {
          items: [
            { year: 2022, estimated: false, unreadable: true, grossActual: null, grossTarget: null, netActual: null, netTarget: 300_000_000, bonusActual: null, bonusTarget: null, sideActual: null, sideTarget: null },
          ],
        },
      }),
    });
    show('/income', <IncomePage />);
    await findDataId('income-unreadable');
    expect(byDataId('income-2022-netActual').textContent).toBe('không đọc được');
    expect(byDataId('income-2022-netTarget').textContent).toContain('đã ẩn');
  });
});
