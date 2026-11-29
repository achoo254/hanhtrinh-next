/**
 * AI pictures on the web: grouping jobs by subject, the Vietnamese reset date, the timeline showing a drawn picture or
 * the default one with its action, a refused request explained, and the portrait panel's upload checks.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, dashboardRoutes, EMPTY_SUMMARY, findDataId, mockApi, show } from '../career-page-test-support';
import { HomePage } from '../pages/home-page';
import { ProfilePage } from '../pages/profile-page';
import { artBySubject, subjectKey, type ArtJob } from './art-api';
import { saigonDate } from './art-error-message';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const POSITION_ID = '11111111-1111-4111-8111-111111111111';
const position = { id: POSITION_ID, company: 'Công ty A', title: 'Kỹ sư', startDate: '2022-03-01', endDate: null, description: null, industry: null, leaveReason: null, estimated: false, achievements: [] };
const job = (over: Partial<ArtJob>): ArtJob => ({ id: 'j', kind: 'image', positionId: POSITION_ID, year: null, status: 'done', error: null, createdAt: '2026-11-01T00:00:00Z', fileUrl: '/api/art/files/j', mediaType: 'image/png', ...over });
const overview = (jobs: readonly ArtJob[], portrait = true) => ({
  portrait: { present: portrait, keep: false, uploadedAt: portrait ? '2026-11-28T18:00:00Z' : null },
  hasReference: false,
  quota: { imagesThisMonth: 2, imageLimit: 20, imagesResetAt: '2026-11-30T17:00:00Z', clipsThisYear: 0, clipLimit: 1, clipsResetAt: '2026-12-31T17:00:00Z' },
  jobs,
});

describe('artBySubject', () => {
  it('keeps the newest drawn file and only a request newer than it', () => {
    const map = artBySubject([
      job({ id: 'old', createdAt: '2026-10-01T00:00:00Z' }),
      job({ id: 'new', createdAt: '2026-11-01T00:00:00Z' }),
      job({ id: 'stale-failed', status: 'failed', createdAt: '2026-09-01T00:00:00Z', fileUrl: null }),
      job({ id: 'waiting', status: 'pending', year: 2022, positionId: null, createdAt: '2026-11-02T00:00:00Z', fileUrl: null }),
    ]);
    expect(map.get(subjectKey('image', { positionId: POSITION_ID }))).toMatchObject({ done: { id: 'new' }, open: null });
    expect(map.get(subjectKey('image', { year: 2022 }))).toMatchObject({ done: null, open: { id: 'waiting' } });
  });

  it('gives the reset date in Vietnam, a day later than the UTC instant', () => {
    expect(saigonDate('2026-11-30T17:00:00.000Z')).toBe('2026-12-01');
  });
});

describe('timeline pictures', () => {
  it('shows the drawn picture of a job, the default one for the year with a draw action, and a waiting request', async () => {
    mockApi({
      ...dashboardRoutes(EMPTY_SUMMARY),
      'GET /api/positions': () => ({ body: { items: [position] } }),
      'GET /api/art': () => ({ body: overview([job({}), job({ id: 'y', positionId: null, year: 2022, status: 'pending', fileUrl: null, mediaType: null })]) }),
    });
    show('/', <HomePage />);
    const picture = await findDataId('art-picture');
    expect(picture.getAttribute('src')).toBe('/api/art/files/j');
    expect(picture.getAttribute('alt')).toContain('Kỹ sư');
    const yearCard = byDataId('timeline-year-art');
    expect(yearCard.querySelector('[data-id="timeline-visual"]')).not.toBeNull();
    expect(yearCard.querySelector('.tl-recap-title')?.textContent).toBe('Tổng kết năm 2022');
    expect(yearCard.querySelector('[data-id="art-status"]')?.textContent).toContain('Đang chờ máy vẽ');
    expect(yearCard.querySelector('[data-id="timeline-year-stats"]')?.textContent).toContain('Công việc1');
    // No drawn year picture yet: the clip button is there, disabled, with the reason.
    expect(yearCard.querySelector<HTMLButtonElement>('[data-id="timeline-clip-locked"] button')?.disabled).toBe(true);
    expect(yearCard.querySelector('[data-id="timeline-clip-locked"]')?.textContent).toContain('Cần có một ảnh đã vẽ');
  });

  it('shows the year clip in place of the year picture once the clip is made', async () => {
    const year = { positionId: null, year: 2022 };
    mockApi({
      ...dashboardRoutes(EMPTY_SUMMARY),
      'GET /api/positions': () => ({ body: { items: [position] } }),
      'GET /api/art': () => ({ body: overview([job({ id: 'yi', ...year }), job({ id: 'yc', kind: 'clip', ...year, fileUrl: '/api/art/files/yc', mediaType: 'video/mp4' })]) }),
    });
    show('/', <HomePage />);
    const clip = await findDataId('art-clip');
    const recap = byDataId('timeline-year-art');
    expect(recap.contains(clip)).toBe(true);
    expect(recap.querySelector('[data-id="art-picture"]')).toBeNull();
    expect(recap.querySelector('[data-id="art-draw"]')?.textContent).toBe('Vẽ lại ảnh');
  });

  it('still shows the timeline with default pictures when the pictures cannot be read', async () => {
    mockApi({ ...dashboardRoutes(EMPTY_SUMMARY), 'GET /api/positions': () => ({ body: { items: [position] } }) });
    show('/', <HomePage />);
    await findDataId('timeline-position');
    expect(document.querySelector('[data-id="art-draw"]')).toBeNull();
    expect(byDataId('timeline-position').querySelector('[data-id="timeline-visual"]')).not.toBeNull();
  });

  it('explains a refused request and links to the portrait upload', async () => {
    const fetchMock = mockApi({
      ...dashboardRoutes(EMPTY_SUMMARY),
      'GET /api/positions': () => ({ body: { items: [position] } }),
      'GET /api/art': () => ({ body: overview([], false) }),
      'POST /api/art/jobs': () => ({ status: 409, body: { error: 'portrait-required' } }),
    });
    show('/', <HomePage />);
    const card = await findDataId('timeline-position');
    const draw = card.querySelector<HTMLButtonElement>('[data-id="art-draw"]');
    if (!draw) throw new Error('no draw button');
    fireEvent.click(draw);
    const refused = await findDataId('art-refused');
    expect(refused.textContent).toContain('Cần ảnh chân dung trước');
    expect(refused.querySelector('a')?.getAttribute('href')).toBe('/profile#art');
    const posted = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
    expect(JSON.parse(String((posted?.[1] as RequestInit).body))).toEqual({ kind: 'image', positionId: POSITION_ID });
  });
});

describe('portrait panel', () => {
  const profile = { slug: 'lan-anh', displayName: null, headline: null, bio: null, publicEnabled: false };

  it('refuses a file of the wrong type or too large before uploading, and uploads a good one', async () => {
    const fetchMock = mockApi({
      'GET /api/profile': () => ({ body: profile }),
      'GET /api/art': () => ({ body: overview([], false) }),
      'PUT /api/art/portrait': () => ({ status: 204 }),
    });
    show('/profile', <ProfilePage />);
    const input = (await findDataId('art-portrait-input')) as HTMLInputElement;
    expect(byDataId('art-quota').textContent).toContain('2/20');

    fireEvent.change(input, { target: { files: [new File(['x'], 'cv.pdf', { type: 'application/pdf' })] } });
    expect((await findDataId('art-error')).textContent).toContain('JPEG, PNG hoặc WebP');

    const big = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [big] } });
    await waitFor(() => expect(byDataId('art-error').textContent).toContain('8 MB'));
    expect(fetchMock.mock.calls.some(([path]) => path === '/api/art/portrait')).toBe(false);

    fireEvent.change(input, { target: { files: [new File(['img'], 'me.png', { type: 'image/png' })] } });
    await waitFor(() => expect(byDataId('art-note').textContent).toContain('Đã lưu ảnh chân dung'));
    const put = fetchMock.mock.calls.find(([path, init]) => path === '/api/art/portrait' && (init as RequestInit).method === 'PUT');
    expect((put?.[1] as RequestInit).headers).toEqual({ 'Content-Type': 'image/png' });
  });
});
