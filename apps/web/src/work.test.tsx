/** Work in progress: the /work page (add, one-click moves, saving a finished task to the journey) and the dashboard card. */
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { byDataId, dashboardRoutes, EMPTY_SUMMARY, findDataId, mockApi, show } from './career-page-test-support';
import { todayIso } from './career/format-date';
import { HomePage } from './pages/home-page';
import { currentPositionId, WorkPage } from './pages/work-page';

interface Job {
  readonly id: string;
  readonly company: string;
  readonly title: string;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly achievements: readonly never[];
}
const OLD_JOB: Job = { id: 'old', company: 'Old Co', title: 'Dev', startDate: '2018-01-01', endDate: '2021-12-31', achievements: [] };
const JOB: Job = { id: 'job', company: 'Acme', title: 'Lead', startDate: '2022-01-01', endDate: null, achievements: [] };
const item = (id: string, title: string, status: string, extra: object = {}) => ({
  id,
  title,
  note: null,
  status,
  positionId: 'job',
  startedOn: '2026-12-01',
  doneOn: status === 'done' ? '2026-12-10' : null,
  achievementId: null,
  ...extra,
});
const NOW = item('now', 'Migrate billing', 'doing');
const ASIDE = item('aside', 'Write the runbook', 'paused');
const FINISHED = item('finished', 'Launch v2', 'done');

const positionRow = (p: Job) => ({ ...p, description: null, industry: null, leaveReason: null, estimated: false, translations: null, cvShown: false, cvText: null });
const routes = (items: readonly object[]) => ({
  'GET /api/work-items': () => ({ body: { items } }),
  'GET /api/positions': () => ({ body: { items: [positionRow(JOB), positionRow(OLD_JOB)] } }),
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('files a new task under the current job, started today', async () => {
  expect(currentPositionId([OLD_JOB, JOB] as never)).toBe('job');
  const created = vi.fn();
  mockApi({
    ...routes([]),
    'POST /api/work-items': (body) => {
      created(body);
      return { status: 201, body: NOW };
    },
  });
  show('/work', <WorkPage />);
  fireEvent.click(await findDataId('work-add'));
  fireEvent.change(await findDataId('work-form-title'), { target: { value: 'Migrate billing' } });
  fireEvent.click(byDataId('work-form-save'));
  await waitFor(() => expect(created).toHaveBeenCalledWith(expect.objectContaining({ title: 'Migrate billing', status: 'doing', positionId: 'job', startedOn: todayIso() })));
});

it('lists work being done and put aside, hides finished work until asked, and moves a task in one click', async () => {
  const moved = vi.fn();
  mockApi({
    ...routes([NOW, ASIDE, FINISHED]),
    'PATCH /api/work-items/now': (body) => {
      moved(body);
      return { body: { ...NOW, status: 'done' } };
    },
  });
  show('/work', <WorkPage />);
  await findDataId('work-actions');
  const text = byDataId('page').textContent ?? '';
  expect(text).toContain('Migrate billing');
  expect(text).toContain('Write the runbook');
  expect(text).not.toContain('Launch v2');

  fireEvent.click(byDataId('work-filter-showDone'));
  await waitFor(() => expect(byDataId('page').textContent).toContain('Launch v2'));

  const first = within(document.querySelectorAll<HTMLElement>('[data-id="work-actions"]')[0] ?? document.body);
  fireEvent.click(first.getByRole('button', { name: 'Đánh dấu xong: Migrate billing' }));
  await waitFor(() => expect(moved).toHaveBeenCalledWith({ status: 'done' }));
});

it('saves a finished task with a job to the journey, and says when it is there', async () => {
  const promoted = vi.fn();
  mockApi({
    ...routes([FINISHED, item('saved', 'Old launch', 'done', { achievementId: 'a1' })]),
    'POST /api/work-items/finished/promote': (body) => {
      promoted(body);
      return { status: 201, body: { workItem: { ...FINISHED, achievementId: 'a2' }, achievement: { id: 'a2', positionId: 'job', kind: 'project', title: 'Launch v2', description: null, achievedOn: '2026-12-10', translations: null, cvShown: false, cvText: null } } };
    },
  });
  show('/work', <WorkPage />);
  fireEvent.click(await findDataId('work-filter-showDone'));
  fireEvent.click(await findDataId('work-to-project'));
  await waitFor(() => expect(promoted).toHaveBeenCalledWith({ kind: 'project' }));
  expect(document.querySelectorAll('[data-id="work-to-project"]')).toHaveLength(1);
  expect(byDataId('work-promoted').textContent).toContain('Đã lưu vào hành trình');
});

it('the dashboard card shows what is being done and how many are paused', async () => {
  mockApi({ ...dashboardRoutes({ ...EMPTY_SUMMARY, skillCount: 1 }), 'GET /api/work-items': () => ({ body: { items: [NOW, ASIDE, FINISHED] } }) });
  show('/', <HomePage />);
  const card = await findDataId('work-card');
  await waitFor(() => expect(within(card).getAllByRole('listitem')).toHaveLength(1));
  expect(card.textContent).toContain('Migrate billing');
  expect(card.textContent).toContain('1 việc tạm dừng');
  expect(card.textContent).not.toContain('Launch v2');
});
