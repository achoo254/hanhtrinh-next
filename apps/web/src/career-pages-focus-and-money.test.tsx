/**
 * Career pages, second part: unreadable amounts in the dashboard summary, money inputs blurred while amounts are
 * hidden, where keyboard focus goes in an editable list, adding an income year that already exists, a refused list
 * field, and forgetting "show amounts" on sign-out.
 */
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { amounts, byDataId, dashboardRoutes, findDataId, mockApi, show } from './career-page-test-support';
import { MONEY_VISIBLE_KEY } from './career/money-visibility';
import { HomePage } from './pages/home-page';
import { IncomePage } from './pages/income-page';
import { JournalPage, SkillsPage } from './pages/records-pages';
import { SalaryPage } from './pages/salary-page';

const year = new Date().getFullYear();
const focused = (): Element | null => document.activeElement;

beforeEach(() => window.sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('unreadable amounts in the summary', () => {
  // Shaped exactly like GET /api/summary: readable items carry no flag; an unreadable year has `unreadable: true` and
  // null amounts; an unreadable salary step stays in the list with `monthlySalary: null, unreadable: true`.
  const unreadableYear = { year, estimated: false, unreadable: true, actual: amounts(null), target: amounts(400_000_000) };
  const step = (id: string, effectiveOn: string, monthlySalary: number | null) => ({
    id,
    effectiveOn,
    monthlySalary,
    reason: 'raise',
    positionId: null,
    estimated: false,
    ...(monthlySalary === null ? { unreadable: true } : {}),
  });

  it('says "không đọc được" for this year and for the salary in force, and lists every step for screen readers', async () => {
    mockApi(
      dashboardRoutes({
        incomeSeries: [unreadableYear],
        salarySteps: [step('a', `${year - 2}-01-01`, 20_000_000), step('b', `${year - 1}-01-01`, null), step('c', `${year + 2}-01-01`, 90_000_000)],
        skillCount: 0,
      }),
    );
    show('/', <HomePage />);
    expect((await findDataId('this-year-actual')).textContent).toContain('không đọc được');
    expect(byDataId('this-year-actual').textContent).not.toContain('—');
    expect(byDataId('this-year-salary').textContent).toContain('không đọc được');
    expect(byDataId('this-year-salary').textContent).not.toContain('90.000.000');
    const salaryTable = byDataId('income-chart-salary-table');
    expect(within(salaryTable).getAllByRole('row')).toHaveLength(4);
    expect(within(salaryTable).getByText('không đọc được')).not.toBeNull();
    expect(within(byDataId('income-chart-table')).getByText('không đọc được')).not.toBeNull();
  });

  it('shows the latest salary already in force, not a planned future one', async () => {
    mockApi(dashboardRoutes({ incomeSeries: [], salarySteps: [step('a', `${year - 1}-05-01`, 25_000_000), step('c', `${year + 1}-01-01`, 90_000_000)], skillCount: 0 }));
    show('/', <HomePage />);
    fireEvent.click(await findDataId('money-toggle'));
    expect(byDataId('this-year-salary').textContent).toContain('25.000.000 ₫');
  });
});

describe('money inputs while amounts are hidden', () => {
  it('blur the typed amount until the field has focus, and never put it in a title or aria attribute', async () => {
    mockApi({ 'GET /api/salary-changes': () => ({ body: { items: [] } }), 'GET /api/positions': () => ({ body: { items: [] } }) });
    show('/salary', <SalaryPage />);
    fireEvent.click(await findDataId('salary-add'));
    const input = byDataId('salary-form-monthlySalary') as HTMLInputElement;
    expect(input.getAttribute('inputmode')).toBe('text');
    expect(input.className).toContain('money-blur');

    fireEvent.focus(input);
    expect(input.className).not.toContain('money-blur');
    fireEvent.change(input, { target: { value: '35tr' } });
    fireEvent.blur(input);
    expect(input.value).toBe('35.000.000');
    expect(input.className).toContain('money-blur');
    for (const attribute of [...input.attributes]) {
      if (attribute.name === 'value') continue;
      expect(attribute.value, attribute.name).not.toContain('35');
    }

    fireEvent.click(byDataId('money-toggle'));
    expect(input.className).not.toContain('money-blur');
  });
});

describe('focus in an editable list', () => {
  const skills = ['Go', 'Rust', 'SQL'].map((name, i) => ({ id: `0000000${i}-0000-4000-8000-000000000000`, name, startedYear: null, level: 3 }));

  function showSkills(): void {
    let items = [...skills];
    mockApi({
      'GET /api/skills': () => ({ body: { items } }),
      ...Object.fromEntries(
        skills.map((s) => [
          `DELETE /api/skills/${s.id}`,
          () => {
            items = items.filter((x) => x.id !== s.id);
            return { status: 204 };
          },
        ]),
      ),
    });
    show('/skills', <SkillsPage />);
  }
  const itemButton = (index: number, id: string): HTMLElement => {
    const item = document.querySelectorAll<HTMLElement>('[data-id=skill-item]')[index];
    const button = item?.querySelector<HTMLElement>(`[data-id=${id}]`);
    if (!button) throw new Error(`no ${id} in item ${index}`);
    return button;
  };

  it('moves to the confirm button on Delete, announces the question, and goes back to Delete on Cancel', async () => {
    showSkills();
    await findDataId('skill-item');
    fireEvent.click(itemButton(0, 'skill-delete'));
    await waitFor(() => expect(focused()).toBe(itemButton(0, 'skill-delete-confirm')));
    const question = byDataId('skill-delete-question');
    expect(question.getAttribute('role')).toBe('status');
    expect(question.getAttribute('aria-live')).toBe('polite');

    fireEvent.click(itemButton(0, 'skill-delete-cancel'));
    await waitFor(() => expect(focused()).toBe(itemButton(0, 'skill-delete')));
  });

  it("lands on the next item's first action after a deletion, and on Add after the last one", async () => {
    showSkills();
    await findDataId('skill-item');
    fireEvent.click(itemButton(0, 'skill-delete'));
    fireEvent.click(itemButton(0, 'skill-delete-confirm'));
    await waitFor(() => expect(document.querySelectorAll('[data-id=skill-item]')).toHaveLength(2));
    expect(focused()?.getAttribute('aria-label')).toBe('Sửa Rust');

    fireEvent.click(itemButton(1, 'skill-delete'));
    fireEvent.click(itemButton(1, 'skill-delete-confirm'));
    await waitFor(() => expect(document.querySelectorAll('[data-id=skill-item]')).toHaveLength(1));
    expect(focused()).toBe(byDataId('skill-add'));
  });

  it('focuses the first field of an opened form and returns to the button that opened it', async () => {
    showSkills();
    await findDataId('skill-item');
    fireEvent.click(itemButton(1, 'skill-edit'));
    await waitFor(() => expect(focused()).toBe(byDataId('skill-form-name')));
    fireEvent.click(byDataId('skill-form-cancel'));
    await waitFor(() => expect(focused()).toBe(itemButton(1, 'skill-edit')));

    fireEvent.click(byDataId('skill-add'));
    await waitFor(() => expect(focused()).toBe(byDataId('skill-form-name')));
    fireEvent.click(byDataId('skill-form-cancel'));
    await waitFor(() => expect(focused()).toBe(byDataId('skill-add')));
  });
});

describe('adding an income year that exists', () => {
  const row = { year: 2023, estimated: false, grossActual: null, grossTarget: null, netActual: 420_000_000, netTarget: null, bonusActual: null, bonusTarget: null, sideActual: null, sideTarget: null };

  it('offers to edit a year already listed, without sending anything', async () => {
    const fetchMock = mockApi({ 'GET /api/income-years': () => ({ body: { items: [row] } }) });
    show('/income', <IncomePage />);
    fireEvent.click(await findDataId('income-add'));
    fireEvent.change(byDataId('income-form-year'), { target: { value: '2023' } });
    fireEvent.click(byDataId('income-form-save'));
    expect(byDataId('income-form-year-error').textContent).toContain('Năm này đã có');
    expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(false);

    fireEvent.click(await findDataId('income-form-edit-existing'));
    await waitFor(() => expect(document.querySelector('[data-id=income-new]')).toBeNull());
    expect(byDataId('income-item').querySelector('[data-id=income-form]')).not.toBeNull();
    await waitFor(() => expect(focused()).toBe(byDataId('income-form-grossActual')));
  });

  it('turns the server\'s 409 year-exists into words and an offer to edit, never a merge', async () => {
    let items: unknown[] = [];
    const puts: string[] = [];
    mockApi({
      'GET /api/income-years': () => ({ body: { items } }),
      'PUT /api/income-years/2023?create=1': () => {
        puts.push('create');
        // Recorded meanwhile in another tab: the server refuses to merge.
        items = [row];
        return { status: 409, body: { error: 'year-exists' } };
      },
    });
    show('/income', <IncomePage />);
    fireEvent.click(await findDataId('income-add'));
    fireEvent.change(byDataId('income-form-year'), { target: { value: '2023' } });
    fireEvent.change(byDataId('income-form-netActual'), { target: { value: '1 tỷ' } });
    fireEvent.click(byDataId('income-form-save'));
    expect((await findDataId('income-form-error')).textContent).toBe('Năm này đã có. Hãy sửa dòng của năm đó.');
    expect(puts).toEqual(['create']);
    expect(byDataId('income-form-edit-existing').textContent).toBe('Sửa năm 2023');

    fireEvent.click(byDataId('income-form-edit-existing'));
    await waitFor(() => expect(byDataId('income-item').querySelector('[data-id=income-form]')).not.toBeNull());
    expect((byDataId('income-form-netActual') as HTMLInputElement).value).toBe('420.000.000');
  });
});

describe('a refused field inside a list', () => {
  it('marks the tags field when the server names one tag ("tags.0")', async () => {
    mockApi({ 'GET /api/journal': () => ({ body: { items: [] } }), 'POST /api/journal': () => ({ status: 400, body: { error: 'invalid-input', field: 'tags.0' } }) });
    show('/journal', <JournalPage />);
    fireEvent.click(await findDataId('journal-add'));
    fireEvent.change(byDataId('journal-form-content'), { target: { value: 'Shipped it' } });
    fireEvent.change(byDataId('journal-form-tags'), { target: { value: 'x' } });
    fireEvent.click(byDataId('journal-form-save'));
    await waitFor(() => expect(byDataId('journal-form-tags').getAttribute('aria-invalid')).toBe('true'));
  });
});

describe('signing out', () => {
  it('forgets "show amounts" for this tab', async () => {
    window.sessionStorage.setItem(MONEY_VISIBLE_KEY, '1');
    mockApi({ ...dashboardRoutes({ incomeSeries: [], salarySteps: [], skillCount: 1 }), 'POST /auth/logout': () => ({ status: 204 }) });
    show('/', <HomePage />);
    expect((await findDataId('money-toggle')).textContent).toBe('Ẩn số tiền');
    const signOut = await findDataId('account-menu-sign-out');
    fireEvent.click(signOut);
    await waitFor(() => expect(document.querySelector('[data-id=public-sign-in]')).not.toBeNull());
    expect(window.sessionStorage.getItem(MONEY_VISIBLE_KEY)).toBeNull();
  });
});
