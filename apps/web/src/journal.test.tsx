/** Journal entries: short moments on the timeline, the whole text on /journal. */
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { byDataId, dashboardRoutes, EMPTY_SUMMARY, findDataId, mockApi, show } from './career-page-test-support';
import { HomePage } from './pages/home-page';
import { JournalPage } from './pages/records-pages';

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
