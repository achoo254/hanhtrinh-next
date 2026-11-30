/** Journal entries: short moments on the timeline, the whole text on /journal. */
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { byDataId, dashboardRoutes, EMPTY_SUMMARY, findDataId, mockApi, show } from './career-page-test-support';
import { MONEY_VISIBLE_KEY } from './career/money-visibility';
import { HomePage } from './pages/home-page';
import { JournalPage } from './pages/records-pages';
import { SalaryPage } from './pages/salary-page';

const LONG = {
  id: 'long',
  happenedOn: '2024-05-02',
  content: `Two teams became one. I joined the platform team.\n\n## Before\n- First point\n- Second point\n\n${'More detail. '.repeat(60)}`,
  tags: ['team'],
  showOnTimeline: true,
};
const NOTE = { id: 'note', happenedOn: '2024-06-01', content: 'Where the numbers come from', tags: [], showOnTimeline: false };
const journal = { 'GET /api/journal': () => ({ body: { items: [NOTE, LONG] } }) };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.removeItem(MONEY_VISIBLE_KEY);
});

it('the timeline shows a moment as a title and an excerpt linking to the entry, and leaves the reference note out', async () => {
  mockApi({ ...dashboardRoutes(EMPTY_SUMMARY), ...journal });
  show('/', <HomePage />);
  const year = within(await findDataId('timeline-journal'));
  expect(year.getAllByRole('listitem')).toHaveLength(1);
  const link = year.getByRole('link', { name: 'Two teams became one' });
  expect(link.getAttribute('href')).toBe('/journal#journal-long');
  const text = byDataId('timeline-journal').textContent ?? '';
  expect(text).not.toContain('##');
  expect(text.length).toBeLessThan(400);
});

it('/journal draws headings and lists, folds a long entry until asked, and marks the note kept off the timeline', async () => {
  mockApi(journal);
  show('/journal', <JournalPage />);
  const toggle = await findDataId('journal-toggle');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  const entry = document.getElementById('journal-long');
  expect(entry?.querySelector('.journal-heading')?.textContent).toBe('Before');
  expect([...(entry?.querySelectorAll('.journal-points li') ?? [])].map((li) => li.textContent)).toEqual(['First point', 'Second point']);
  expect(document.querySelectorAll('[data-id="journal-off-timeline"]')).toHaveLength(1);
});

it('opens and focuses the entry the address points at', async () => {
  mockApi(journal);
  show('/journal#journal-long', <JournalPage />);
  expect((await findDataId('journal-toggle')).getAttribute('aria-expanded')).toBe('true');
  await waitFor(() => expect(document.activeElement?.id).toBe('journal-long'));
});

it('the form sends whether the entry shows on the timeline', async () => {
  const saved = vi.fn();
  mockApi({
    ...journal,
    'PATCH /api/journal/note': (body) => {
      saved(body);
      return { body: NOTE };
    },
  });
  show('/journal', <JournalPage />);
  fireEvent.click(await findDataId('journal-edit'));
  const box = (await findDataId('journal-form-showOnTimeline')) as HTMLInputElement;
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  fireEvent.click(byDataId('journal-form-save'));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({ showOnTimeline: true })));
});

const PAID = { ...NOTE, id: 'paid', content: 'Bonus of 32 tr agreed. In 2022: 327,4 tr / 296,5 tr, in 2023: 389,2 / 373,8', showOnTimeline: true };

/** What a screen reader gets: the text without its aria-hidden parts. */
const spoken = (element: HTMLElement): string => {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? '';
};

it('/journal hides the amounts in an entry until revealed, and its text box until focused', async () => {
  mockApi({ 'GET /api/journal': () => ({ body: { items: [PAID] } }) });
  show('/journal', <JournalPage />);
  const text = await findDataId('journal-text');
  expect(spoken(text)).toMatch(/^Bonus of \S.* agreed\. In 2022: /);
  for (const digits of ['32', '327,4', '296,5', '389,2', '373,8']) expect(spoken(text)).not.toContain(digits);

  fireEvent.click(byDataId('journal-edit'));
  const box = await findDataId('journal-form-content');
  expect(box.className).toContain('money-blur');
  fireEvent.focus(box);
  expect(box.className).not.toContain('money-blur');
  fireEvent.click(byDataId('journal-form-cancel'));

  fireEvent.click(byDataId('money-toggle'));
  expect(spoken(await findDataId('journal-text'))).toBe(PAID.content);
});

it('the timeline hides them too, in the title and in the excerpt', async () => {
  mockApi({ ...dashboardRoutes(EMPTY_SUMMARY), 'GET /api/journal': () => ({ body: { items: [PAID] } }) });
  show('/', <HomePage />);
  const moment = await findDataId('timeline-moment');
  for (const digits of ['32 tr', '327,4', '389,2', '373,8']) expect(spoken(moment)).not.toContain(digits);
  fireEvent.click(byDataId('money-toggle'));
  expect(spoken(byDataId('timeline-moment'))).toContain('389,2 / 373,8');
});

it('/salary hides the amounts of a note', async () => {
  const change = { id: 's1', effectiveOn: '2026-10-01', monthlySalary: 1000, reason: 'raise', note: 'P1 6 tr, 32 → 34 tr (+5,3%)', positionId: null, estimated: false, unreadable: false };
  mockApi({ 'GET /api/salary-changes': () => ({ body: { items: [change] } }), 'GET /api/positions': () => ({ body: { items: [] } }) });
  show('/salary', <SalaryPage />);
  const note = (await findDataId('salary-item')).querySelector<HTMLElement>('.record-desc');
  if (!note) throw new Error('no note');
  expect(spoken(note)).not.toMatch(/6 tr|32|34/);
  expect(spoken(note)).toContain('(+5,3%)');
  fireEvent.click(byDataId('money-toggle'));
  expect(spoken(note)).toBe(change.note);
});

it('an unreadable entry says so, stays off the timeline, and is not overwritten by a save that leaves it blank', async () => {
  const broken = { id: 'broken', happenedOn: '2024-07-01', content: null, unreadable: true, tags: ['team'], showOnTimeline: true };
  const saved = vi.fn();
  mockApi({
    'GET /api/journal': () => ({ body: { items: [broken] } }),
    'PATCH /api/journal/broken': (body) => {
      saved(body);
      return { body: broken };
    },
  });
  show('/journal', <JournalPage />);
  await findDataId('journal-unreadable');
  fireEvent.click(byDataId('journal-edit'));
  await findDataId('journal-form-unreadable');
  fireEvent.click(byDataId('journal-form-save'));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(saved.mock.calls[0]?.[0]).not.toHaveProperty('content');
  cleanup();

  mockApi({ ...dashboardRoutes(EMPTY_SUMMARY), 'GET /api/journal': () => ({ body: { items: [broken, LONG] } }) });
  show('/', <HomePage />);
  await findDataId('timeline-moment');
  expect(document.querySelectorAll('[data-id="timeline-moment"]')).toHaveLength(1);
});

it('an unreadable salary note says so and is sent only when typed again', async () => {
  const change = { id: 's1', effectiveOn: '2026-10-01', monthlySalary: 1000, reason: 'raise', note: null, noteUnreadable: true, positionId: null, estimated: false };
  const saved = vi.fn();
  mockApi({
    'GET /api/salary-changes': () => ({ body: { items: [change] } }),
    'GET /api/positions': () => ({ body: { items: [] } }),
    'PATCH /api/salary-changes/s1': (body) => {
      saved(body);
      return { body: change };
    },
  });
  show('/salary', <SalaryPage />);
  await findDataId('salary-note-unreadable');
  fireEvent.click(byDataId('salary-edit'));
  await findDataId('salary-form-note-unreadable');
  fireEvent.click(byDataId('salary-form-save'));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(saved.mock.calls[0]?.[0]).not.toHaveProperty('note');

  fireEvent.click(await findDataId('salary-edit'));
  fireEvent.change(await findDataId('salary-form-note'), { target: { value: 'Typed again' } });
  fireEvent.click(byDataId('salary-form-save'));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(saved.mock.calls[1]?.[0]).toMatchObject({ note: 'Typed again' });
});
