/**
 * Work in progress: the task list at /work/items (add, one-click moves, logging time, saving a finished task to the
 * journey), the overview at /work with its HTML report, the follow-ups, and the dashboard card.
 */
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { byDataId, dashboardRoutes, EMPTY_SUMMARY, findDataId, mockApi, show } from './career-page-test-support';
import { todayIso } from './career/format-date';
import { FollowUpsPage } from './pages/follow-ups-page';
import { HomePage } from './pages/home-page';
import { WorkOverviewPage } from './pages/work-overview-page';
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
  project: null,
  status,
  positionId: 'job',
  startedOn: '2026-12-01',
  dueOn: null,
  focusOn: null,
  blocker: null,
  doneOn: status === 'done' ? '2026-12-10' : null,
  achievementId: null,
  updatedAt: new Date().toISOString(),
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
  show('/work/items', <WorkPage />);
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
  show('/work/items', <WorkPage />);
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
  show('/work/items', <WorkPage />);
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

const today = todayIso();
const daysFromToday = (days: number): string => {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const overviewRoutes = (items: readonly object[], extra: object = {}) => ({
  ...routes(items),
  'GET /api/work-time': () => ({ body: { items: [{ id: 't1', workItemId: 'now', spentOn: today, minutes: 90 }, { id: 't2', workItemId: 'late', spentOn: today, minutes: 30 }] } }),
  'GET /api/work-follow-ups': () => ({
    body: {
      items: [
        { id: 'f1', kind: 'meeting', title: 'Review with CMO', note: null, workItemId: 'now', happenedOn: daysFromToday(-3), dueOn: daysFromToday(-1), doneOn: null },
        { id: 'f2', kind: 'decision', title: 'Closed decision', note: null, workItemId: null, happenedOn: daysFromToday(-9), dueOn: null, doneOn: daysFromToday(-8) },
      ],
    },
  }),
  ...extra,
});
const PROJECT_ITEMS = [
  item('now', 'Migrate billing', 'doing', { project: 'OneDash', focusOn: today }),
  item('late', 'Sign agent commands', 'doing', { project: 'OneDash', positionId: null, dueOn: daysFromToday(-2), blocker: 'Waiting for <portal> team' }),
  item('mail', 'Drive cleanup', 'paused', { project: 'OneMail' }),
];

it('the overview answers what is on the plate: focus, projects, late or blocked work, time and follow-ups', async () => {
  mockApi(overviewRoutes(PROJECT_ITEMS));
  show('/work', <WorkOverviewPage />);
  const stats = await findDataId('work-stats');
  expect(within(byDataId('work-stat-doing')).getByText('2')).toBeTruthy();
  expect(stats.textContent).toContain('2 giờ');
  expect(byDataId('work-focus').textContent).toContain('Migrate billing');
  const projects = byDataId('work-projects').textContent ?? '';
  expect(projects).toContain('OneDash');
  expect(projects).toContain('OneMail');
  const risk = byDataId('work-risk').textContent ?? '';
  expect(risk).toContain('Sign agent commands');
  expect(risk).toContain('Bị kẹt');
  expect(risk).toContain('Trễ 2 ngày');
  expect(byDataId('work-time').textContent).toContain('75%');
  const followUps = byDataId('work-follow-ups').textContent ?? '';
  expect(followUps).toContain('Review with CMO');
  expect(followUps).toContain('Quá hạn');
  expect(followUps).not.toContain('Closed decision');
});

it('project cards show today’s time and recent activity, and the overview fetches again when the tab comes back', async () => {
  const listed = vi.fn();
  const base = overviewRoutes(PROJECT_ITEMS);
  mockApi({
    ...base,
    'GET /api/work-items': () => {
      listed();
      return { body: { items: PROJECT_ITEMS } };
    },
  });
  show('/work', <WorkOverviewPage />);
  const card = (await findDataId('work-projects')).querySelector('[data-id="work-project"]');
  expect(card?.textContent).toContain('OneDash');
  expect(card?.textContent).toContain('Vừa hoạt động');
  expect(card?.textContent).toContain('Hôm nay 2 giờ');
  expect(card?.textContent).toContain('Cập nhật vừa xong');
  expect(listed).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => expect(listed).toHaveBeenCalledTimes(2));
});

it('picks today’s focus in one click from the work under way', async () => {
  const patched = vi.fn();
  mockApi(
    overviewRoutes([item('late', 'Sign agent commands', 'doing')], {
      'PATCH /api/work-items/late': (body: unknown) => {
        patched(body);
        return { body: item('late', 'Sign agent commands', 'doing', { focusOn: today }) };
      },
    }),
  );
  show('/work', <WorkOverviewPage />);
  const list = await findDataId('work-in-progress-list');
  fireEvent.click(within(list).getByRole('button', { name: 'Chọn tập trung hôm nay: Sign agent commands' }));
  await waitFor(() => expect(patched).toHaveBeenCalledWith({ focusOn: today }));
});

it('exports the overview as an HTML file with the recorded text escaped', async () => {
  mockApi(overviewRoutes(PROJECT_ITEMS));
  let saved: Blob | undefined;
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => ((saved = blob), 'blob:report'), revokeObjectURL: () => undefined }));
  show('/work', <WorkOverviewPage />);
  fireEvent.click(await findDataId('work-export'));
  await findDataId('work-exported');
  const html = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(saved ?? new Blob());
  });
  expect(html).toMatch(/^<!DOCTYPE html>/);
  expect(html).toContain('Báo cáo công việc');
  expect(html).toContain('OneDash');
  expect(html).toContain('Waiting for &lt;portal&gt; team');
  expect(html).not.toContain('<portal>');
  expect(html).not.toMatch(/<script|#[0-9a-f]{6}/i);
});

it('logs time on a task from the list', async () => {
  const logged = vi.fn();
  mockApi({
    ...routes([NOW]),
    'POST /api/work-time': (body) => {
      logged(body);
      return { status: 201, body: { id: 't9', workItemId: 'now', spentOn: today, minutes: 75 } };
    },
  });
  show('/work/items', <WorkPage />);
  fireEvent.click(await findDataId('work-log-time'));
  fireEvent.change(await findDataId(`work-time-now-minutes`), { target: { value: '75' } });
  fireEvent.click(byDataId('work-time-now-save'));
  await waitFor(() => expect(logged).toHaveBeenCalledWith({ workItemId: 'now', spentOn: today, minutes: 75 }));
  expect((await findDataId('work-time-logged')).textContent).toContain('1 giờ 15 phút');
});

it('adds a follow-up linked to a task, and closes an open one in one click', async () => {
  const created = vi.fn();
  const closed = vi.fn();
  mockApi({
    ...overviewRoutes([NOW]),
    'POST /api/work-follow-ups': (body) => {
      created(body);
      return { status: 201, body: { id: 'f3', kind: 'decision', title: 'Keep Drive data', note: null, workItemId: 'now', happenedOn: today, dueOn: null, doneOn: null } };
    },
    'PATCH /api/work-follow-ups/f1': (body) => {
      closed(body);
      return { body: { id: 'f1', kind: 'meeting', title: 'Review with CMO', note: null, workItemId: 'now', happenedOn: today, dueOn: null, doneOn: today } };
    },
  });
  show('/work/follow-ups', <FollowUpsPage />);
  fireEvent.click(await findDataId('follow-up-close'));
  await waitFor(() => expect(closed).toHaveBeenCalledWith({ doneOn: today }));

  fireEvent.click(byDataId('follow-up-add'));
  fireEvent.change(await findDataId('follow-up-form-kind'), { target: { value: 'decision' } });
  fireEvent.change(byDataId('follow-up-form-workItemId'), { target: { value: 'now' } });
  fireEvent.change(byDataId('follow-up-form-title'), { target: { value: 'Keep Drive data' } });
  fireEvent.click(byDataId('follow-up-form-save'));
  await waitFor(() => expect(created).toHaveBeenCalledWith({ kind: 'decision', title: 'Keep Drive data', note: null, workItemId: 'now', happenedOn: today, dueOn: null }));
});
