/**
 * Reminders on the web: the "Nhắc nhở Telegram" section of /profile in each of its states, linking (the t.me link to
 * click, then a look every 5 seconds until linked) and unlinking; the dashboard's banners per kind, closed for good
 * with one POST, and a dashboard that still works when the banners cannot be read.
 */
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saigonDate } from '../art/art-error-message';
import { amounts, byDataId, dashboardRoutes, findDataId, mockApi, show, type Handler } from '../career-page-test-support';
import { formatDate } from '../career/format-date';
import { HomePage } from '../pages/home-page';
import { ProfilePage } from '../pages/profile-page';
import { readBanner, readLinkCode } from './reminders-api';
import { LINK_POLL_MS } from './telegram-reminders';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PROFILE = {
  slug: 'lan-anh',
  displayName: 'Lan Anh',
  headline: null,
  bio: null,
  cvPublic: false,
  showBio: true,
  showPositions: true,
  showAchievements: false,
  showSkills: false,
  showCertifications: false,
  showArt: false,
  cvTheme: 'paper',
  cvIndexable: false,
};

const UNLINKED = { enabled: true, botUsername: 'hanhtrinh_bot', linked: false, linkedAt: null, lost: false };
const LINKED_AT = '2026-03-31T13:05:00.000Z';
const LINKED = { ...UNLINKED, linked: true, linkedAt: LINKED_AT };
const LINK_URL = 'https://t.me/hanhtrinh_bot?start=AbC123_-xyz';

function profileRoutes(telegram: Readonly<Record<string, Handler>>): Record<string, Handler> {
  return {
    'GET /api/profile': () => ({ body: PROFILE }),
    'GET /api/art': () => ({ status: 503, body: { error: 'generic' } }),
    ...telegram,
  };
}

const calls = (fetchMock: ReturnType<typeof vi.fn>, method: string, path: string): number =>
  fetchMock.mock.calls.filter(([p, init]) => p === path && ((init as RequestInit | undefined)?.method ?? 'GET') === method).length;

describe('Telegram reminders section', () => {
  it('sits after the public CV section and says what is sent, never an amount', async () => {
    mockApi(profileRoutes({ 'GET /api/telegram': () => ({ body: UNLINKED }) }));
    show('/profile', <ProfilePage />);
    await findDataId('reminders-not-linked');
    const section = byDataId('reminders-section');
    expect(section.id).toBe('reminders');
    expect(byDataId('public-cv-section').compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const what = byDataId('reminders-what').textContent ?? '';
    expect(what).toContain('20:00');
    expect(what).toContain('2/1');
    expect(what).toContain('không bao giờ có số tiền');
  });

  it('says Telegram is not available yet when the server has no bot, and offers no link', async () => {
    mockApi(profileRoutes({ 'GET /api/telegram': () => ({ body: { ...UNLINKED, enabled: false, botUsername: null } }) }));
    show('/profile', <ProfilePage />);
    expect((await findDataId('reminders-disabled')).textContent).toContain('vẫn thấy lời nhắc');
    expect(document.querySelector('[data-id="reminders-link"]')).toBeNull();
    expect(document.querySelector('[data-id="reminders-unlink"]')).toBeNull();
  });

  it('shows the link date and an unlink button when linked', async () => {
    mockApi(profileRoutes({ 'GET /api/telegram': () => ({ body: LINKED }) }));
    show('/profile', <ProfilePage />);
    expect((await findDataId('reminders-linked')).textContent).toBe(`Đã liên kết từ ${formatDate(saigonDate(LINKED_AT), 'vi')}.`);
    expect(byDataId('reminders-unlink').textContent).toBe('Gỡ liên kết');
    expect(document.querySelector('[data-id="reminders-link"]')).toBeNull();
  });

  it('explains a lost link (bot blocked) and offers to link again', async () => {
    mockApi(profileRoutes({ 'GET /api/telegram': () => ({ body: { ...UNLINKED, lost: true } }) }));
    show('/profile', <ProfilePage />);
    expect((await findDataId('reminders-lost')).textContent).toContain('bị chặn');
    expect(byDataId('reminders-link').textContent).toBe('Liên kết Telegram');
    expect(document.querySelector('[data-id="reminders-not-linked"]')).toBeNull();
  });

  it('links: POST, then the t.me link to click with its expiry, then a look every 5 s until linked', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    let polls = 0;
    const fetchMock = mockApi(
      profileRoutes({
        'GET /api/telegram': () => {
          polls += 1;
          // First read on load, then two looks still unlinked, then linked.
          return { body: polls >= 4 ? LINKED : UNLINKED };
        },
        'POST /api/telegram/link': () => ({ status: 201, body: { url: LINK_URL, expiresAt: new Date(Date.now() + 600_000).toISOString() } }),
      }),
    );
    show('/profile', <ProfilePage />);
    fireEvent.click(await findDataId('reminders-link'));

    const open = await findDataId('reminders-open');
    expect(open.getAttribute('href')).toBe(LINK_URL);
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toBe('noopener');
    expect(open.textContent).toBe('Mở Telegram để liên kết');
    expect(byDataId('reminders-expiry').textContent).toMatch(/tới \d{2}:\d{2}/);
    expect(calls(fetchMock, 'POST', '/api/telegram/link')).toBe(1);

    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS));
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS));
    expect(byDataId('reminders-open')).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS));
    await findDataId('reminders-linked');
    expect(document.querySelector('[data-id="reminders-open"]')).toBeNull();

    // Linked: no more looks.
    const reads = calls(fetchMock, 'GET', '/api/telegram');
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS * 3));
    expect(calls(fetchMock, 'GET', '/api/telegram')).toBe(reads);
  });

  it('stops looking once the code is ten minutes old', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const fetchMock = mockApi(
      profileRoutes({
        'GET /api/telegram': () => ({ body: UNLINKED }),
        'POST /api/telegram/link': () => ({ status: 201, body: { url: LINK_URL, expiresAt: new Date(Date.now() + 600_000).toISOString() } }),
      }),
    );
    show('/profile', <ProfilePage />);
    fireEvent.click(await findDataId('reminders-link'));
    await findDataId('reminders-open');
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000 + LINK_POLL_MS));
    expect((await findDataId('reminders-note')).textContent).toContain('hết hạn');
    expect(document.querySelector('[data-id="reminders-open"]')).toBeNull();
    const reads = calls(fetchMock, 'GET', '/api/telegram');
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS * 3));
    expect(calls(fetchMock, 'GET', '/api/telegram')).toBe(reads);
  });

  it('says so when the server has no bot at link time', async () => {
    mockApi(
      profileRoutes({
        'GET /api/telegram': () => ({ body: UNLINKED }),
        'POST /api/telegram/link': () => ({ status: 503, body: { error: 'telegram-disabled' } }),
      }),
    );
    show('/profile', <ProfilePage />);
    fireEvent.click(await findDataId('reminders-link'));
    expect((await findDataId('reminders-error')).textContent).toContain('chưa dùng được');
    expect(document.querySelector('[data-id="reminders-open"]')).toBeNull();
  });

  it('unlinks with DELETE and shows the unlinked state', async () => {
    let status: unknown = LINKED;
    const fetchMock = mockApi(
      profileRoutes({
        'GET /api/telegram': () => ({ body: status }),
        'DELETE /api/telegram/link': () => {
          status = UNLINKED;
          return { status: 204 };
        },
      }),
    );
    show('/profile', <ProfilePage />);
    fireEvent.click(await findDataId('reminders-unlink'));
    await findDataId('reminders-not-linked');
    expect(calls(fetchMock, 'DELETE', '/api/telegram/link')).toBe(1);
    expect(byDataId('reminders-note').textContent).toContain('Đã gỡ liên kết');
    expect(byDataId('reminders-link')).not.toBeNull();
  });
});

describe('reminder readers', () => {
  it('accept only a t.me link with a start code', () => {
    expect(readLinkCode({ url: LINK_URL, expiresAt: '2026-11-29T10:00:00.000Z' }).url).toBe(LINK_URL);
    expect(() => readLinkCode({ url: 'https://evil.example/?start=a', expiresAt: '2026-11-29T10:00:00.000Z' })).toThrow('malformed');
    expect(() => readLinkCode({ url: 'javascript:alert(1)', expiresAt: '2026-11-29T10:00:00.000Z' })).toThrow('malformed');
    expect(() => readLinkCode({ url: LINK_URL, expiresAt: 'soon' })).toThrow('malformed');
  });

  it('skip banners of an unknown kind or without their period', () => {
    expect(readBanner({ id: '2026-Q5', kind: 'quarter-review', year: 2026, quarter: 5 })).toBeNull();
    expect(readBanner({ id: 'x', kind: 'birthday', year: 2026, quarter: null })).toBeNull();
    expect(readBanner({ id: '2027-new-year', kind: 'new-year', year: 2027, quarter: null })).toEqual({ id: '2027-new-year', kind: 'new-year', year: 2027 });
  });
});

describe('reminder banners on the dashboard', () => {
  const year = new Date().getFullYear();
  const SUMMARY = { incomeSeries: [{ year, estimated: false, actual: amounts(150_000_000), target: amounts(400_000_000) }], salarySteps: [], skillCount: 0 };
  const BANNERS = [
    { id: '2026-Q4', kind: 'quarter-review', year: 2026, quarter: 4 },
    { id: '2027-new-year', kind: 'new-year', year: 2027, quarter: null },
    { id: 'telegram-lost', kind: 'telegram-lost', year: null, quarter: null },
  ];

  const banner = (kind: string): HTMLElement => {
    const element = document.querySelector<HTMLElement>(`[data-id="reminder-banner"][data-kind="${kind}"]`);
    if (!element) throw new Error(`no banner ${kind}`);
    return element;
  };
  const link = (element: HTMLElement, id: string): string | null => element.querySelector(`[data-id="${id}"]`)?.getAttribute('href') ?? null;

  it('shows one banner per item with its text and links, above the dashboard grid', async () => {
    mockApi({ ...dashboardRoutes(SUMMARY), 'GET /api/banners': () => ({ body: { items: BANNERS } }) });
    show('/', <HomePage />);
    const region = await findDataId('reminder-banners');
    expect(region.getAttribute('aria-label')).toBe('Lời nhắc');
    await findDataId('dashboard-top');
    expect(region.compareDocumentPosition(byDataId('dashboard-top')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(region.querySelectorAll('[data-id="reminder-banner"]')).toHaveLength(3);

    const quarter = banner('quarter-review');
    expect(quarter.textContent).toContain('Hết quý 4/2026: xem lại roadmap');
    expect(link(quarter, 'banner-roadmap')).toBe('/roadmap');

    const newYear = banner('new-year');
    expect(newYear.textContent).toContain('Năm 2027: chốt thu nhập năm 2026 và đặt mục tiêu');
    expect(link(newYear, 'banner-income')).toBe('/income');
    expect(link(newYear, 'banner-roadmap')).toBe('/roadmap');

    const lost = banner('telegram-lost');
    expect(lost.textContent).toContain('bị chặn');
    expect(link(lost, 'banner-relink')).toBe('/profile#reminders');

    const close = quarter.querySelector('[data-id="reminder-banner-close"]');
    expect(close?.getAttribute('aria-label')).toBe('Đóng lời nhắc');
  });

  it('closes a banner for good: POSTs its id, then hides it', async () => {
    const fetchMock = mockApi({
      ...dashboardRoutes(SUMMARY),
      'GET /api/banners': () => ({ body: { items: BANNERS } }),
      'POST /api/banners/2026-Q4/dismiss': () => ({ status: 204 }),
    });
    show('/', <HomePage />);
    await findDataId('reminder-banners');
    const close = banner('quarter-review').querySelector<HTMLElement>('[data-id="reminder-banner-close"]');
    if (!close) throw new Error('no close button');
    fireEvent.click(close);
    await waitFor(() => expect(document.querySelector('[data-kind="quarter-review"]')).toBeNull());
    expect(calls(fetchMock, 'POST', '/api/banners/2026-Q4/dismiss')).toBe(1);
    expect(document.querySelectorAll('[data-id="reminder-banner"]')).toHaveLength(2);
  });

  it('keeps a banner and says why when closing fails', async () => {
    mockApi({
      ...dashboardRoutes(SUMMARY),
      'GET /api/banners': () => ({ body: { items: BANNERS.slice(0, 1) } }),
      'POST /api/banners/2026-Q4/dismiss': () => ({ status: 500, body: { error: 'generic' } }),
    });
    show('/', <HomePage />);
    await findDataId('reminder-banners');
    fireEvent.click(byDataId('reminder-banner-close'));
    expect((await findDataId('reminder-banner-error')).getAttribute('role')).toBe('alert');
    expect(document.querySelector('[data-kind="quarter-review"]')).not.toBeNull();
  });

  it('leaves the dashboard working when the banners cannot be read', async () => {
    mockApi({ ...dashboardRoutes(SUMMARY), 'GET /api/banners': () => ({ status: 500, body: { error: 'generic' } }) });
    show('/', <HomePage />);
    await findDataId('dashboard-top');
    expect(document.querySelector('[data-id="reminder-banners"]')).toBeNull();
    expect(byDataId('dashboard-top').querySelector('[data-id="this-year-actual"]')).not.toBeNull();
  });
});
