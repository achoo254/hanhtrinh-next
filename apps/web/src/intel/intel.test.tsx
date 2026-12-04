/**
 * The "Tình báo" page: hot news, news about the person's own names and trends in three parts, each item with its trust
 * and the number of groups; the text shown as plain text (never markup or a link); marking read and removing with
 * their requests; the empty state; the dashboard banner for hot news; and the answer read defensively.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, findDataId, mockApi } from '../career-page-test-support';
import { IntelPage } from '../pages/intel-page';
import { readBanner } from '../reminders/reminders-api';
import { show } from '../career-page-test-support';
import { readIntelItem } from './intel-api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  category: 'trend',
  band: 'digest',
  trust: 'unverified',
  score: 0.8,
  text: `Tin ${id}`,
  cves: [],
  entities: [],
  linkHosts: [],
  chatCount: 1,
  firstSeenAt: '2026-12-04T03:00:00.000Z',
  lastSeenAt: '2026-12-04T03:00:00.000Z',
  read: false,
  ...extra,
});

const ITEMS = [
  item('hot-1', { band: 'hot', category: 'own', trust: 'sourced', score: 0.95, cves: ['CVE-2026-1234'], chatCount: 3 }),
  item('own-1', { category: 'own', trust: 'sourced', entities: ['ConnectWise'] }),
  item('trend-1', { text: '<img src=x onerror=alert(1)> hxxps://evil[.]example', linkHosts: ['evil.example'], entities: ['ARTEX', 'Vapor Panda'] }),
  item('trend-2', { text: null, read: true }),
];

const inGroup = (group: string): HTMLElement[] => [...byDataId(group).querySelectorAll<HTMLElement>('[data-id="intel-item"]')];

describe('the intelligence page', () => {
  it('puts hot news, news about the owner and trends in their parts, each with trust and group count', async () => {
    mockApi({ 'GET /api/intel': () => ({ body: { items: ITEMS } }) });
    show('/intel', <IntelPage />);
    await findDataId('intel-hot');
    expect(inGroup('intel-hot')).toHaveLength(1);
    expect(inGroup('intel-own')).toHaveLength(1);
    expect(inGroup('intel-trend')).toHaveLength(2);
    const hot = inGroup('intel-hot')[0] as HTMLElement;
    expect(hot.textContent).toContain('Có nguồn gốc');
    expect(hot.textContent).toContain('3 nhóm nhắc đến');
    expect(hot.textContent).toContain('CVE-2026-1234');
    expect(inGroup('intel-trend')[0]?.textContent).toContain('Chưa kiểm chứng');
    expect(byDataId('nav-intel').getAttribute('aria-current')).toBe('page');
    expect(byDataId('intel-untrusted').textContent).toContain('người lạ');
  });

  it('shows the text as plain text: no markup, no link', async () => {
    mockApi({ 'GET /api/intel': () => ({ body: { items: ITEMS } }) });
    show('/intel', <IntelPage />);
    await findDataId('intel-trend');
    const card = inGroup('intel-trend')[0] as HTMLElement;
    expect(card.querySelector('img')).toBeNull();
    expect(card.querySelector('a')).toBeNull();
    expect(byDataId('intel-trend').textContent).toContain('<img src=x onerror=alert(1)>');
    expect(card.textContent).toContain('evil.example');
    // A text the server could not open says so.
    expect(inGroup('intel-trend')[1]?.textContent).toContain('Không đọc được nội dung này.');
  });

  it('marks one item read and removes one, with the right requests, then reloads', async () => {
    const fetchMock = mockApi({
      'GET /api/intel': () => ({ body: { items: ITEMS } }),
      'POST /api/intel/hot-1/read': () => ({ status: 204 }),
      'DELETE /api/intel/own-1': () => ({ status: 204 }),
    });
    show('/intel', <IntelPage />);
    await findDataId('intel-hot');
    const markRead = inGroup('intel-hot')[0]?.querySelector('[data-id="intel-mark-read"]');
    fireEvent.click(markRead as Element);
    await waitFor(() => expect(fetchMock.mock.calls.some(([p, init]) => p === '/api/intel/hot-1/read' && (init as RequestInit | undefined)?.method === 'POST')).toBe(true));
    const remove = inGroup('intel-own')[0]?.querySelector('[data-id="intel-remove"]');
    fireEvent.click(remove as Element);
    await waitFor(() => expect(fetchMock.mock.calls.some(([p, init]) => p === '/api/intel/own-1' && (init as RequestInit | undefined)?.method === 'DELETE')).toBe(true));
  });

  it('marks everything read in one request, and offers it only while something is unread', async () => {
    const fetchMock = mockApi({ 'GET /api/intel': () => ({ body: { items: ITEMS } }), 'POST /api/intel/read': () => ({ status: 204 }) });
    show('/intel', <IntelPage />);
    fireEvent.click(await findDataId('intel-mark-all'));
    await waitFor(() => expect(fetchMock.mock.calls.some(([p, init]) => p === '/api/intel/read' && (init as RequestInit | undefined)?.method === 'POST')).toBe(true));
    cleanup();
    mockApi({ 'GET /api/intel': () => ({ body: { items: [item('r', { read: true })] } }) });
    show('/intel', <IntelPage />);
    await findDataId('intel-trend');
    expect(document.querySelector('[data-id="intel-mark-all"]')).toBeNull();
  });

  it('explains how to start when there is no news', async () => {
    mockApi({ 'GET /api/intel': () => ({ body: { items: [] } }) });
    show('/intel', <IntelPage />);
    expect((await findDataId('intel-empty')).textContent).toContain('Chưa có tin nào');
  });
});

describe('reading answers', () => {
  it('refuses an item of the wrong shape, and knows the hot-news banner', () => {
    expect(() => readIntelItem({ ...item('x'), band: 'urgent' })).toThrow();
    expect(() => readIntelItem({ ...item('x'), cves: [1] })).toThrow();
    expect(readBanner({ id: 'intel-hot', kind: 'intel-hot' })).toEqual({ id: 'intel-hot', kind: 'intel-hot' });
    expect(readIntelItem(item('ok')).text).toBe('Tin ok');
  });
});
