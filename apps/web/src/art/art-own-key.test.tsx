/**
 * The web for people the owner's PC does not draw for: the key form on /profile (cost stated, only the last four
 * characters shown back, a refused key explained), the timeline's draw button leading to it, uploading one's own
 * picture onto a timeline card, and why a drawing failed.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, dashboardRoutes, EMPTY_SUMMARY, findDataId, mockApi, show } from '../career-page-test-support';
import { HomePage } from '../pages/home-page';
import { ProfilePage } from '../pages/profile-page';
import type { ArtJob } from './art-api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const POSITION_ID = '22222222-2222-4222-8222-222222222222';
const position = { id: POSITION_ID, company: 'Công ty B', title: 'Kế toán', startDate: '2021-05-01', endDate: null, description: null, industry: null, leaveReason: null, estimated: false, achievements: [] };
const profile = { slug: 'bob', displayName: null, headline: null, bio: null, publicEnabled: false };
const quota = { imagesThisMonth: 0, imageLimit: 20, imagesResetAt: '2026-11-30T17:00:00Z', clipsThisYear: 0, clipLimit: 1, clipsResetAt: '2026-12-31T17:00:00Z' };
const overview = (engine: string, aiKey: object | null, jobs: readonly ArtJob[] = []) => ({ engine, aiKey, portrait: { present: true, keep: false, uploadedAt: '2026-11-28T18:00:00Z' }, hasReference: false, quota, jobs });
const KEY = 'fake-key-abcdefghijklmnopWXYZ';

describe('the key form', () => {
  it('says the cost, saves a key and shows only its last four characters', async () => {
    let saved: object | null = null;
    const fetchMock = mockApi({
      'GET /api/profile': () => ({ body: profile }),
      'GET /api/art': () => ({ body: overview(saved ? 'gemini' : 'none', saved) }),
      'PUT /api/art/ai-key': () => {
        saved = { provider: 'gemini', last4: 'WXYZ', createdAt: '2026-11-29T08:00:00Z' };
        return { body: { aiKey: saved } };
      },
    });
    show('/profile', <ProfilePage />);
    expect((await findDataId('art-key-cost')).textContent).toContain('tài khoản AI của bạn trả');
    expect(document.querySelector('[data-id="art-quota"]')).toBeNull();
    fireEvent.change(byDataId('art-key-form-provider'), { target: { value: 'gemini' } });
    const input = byDataId('art-key-form-key') as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: KEY } });
    fireEvent.submit(byDataId('art-key-form'));
    await waitFor(() => expect(byDataId('art-key-state').textContent).toContain('…WXYZ'));
    expect(byDataId('art-key-state').textContent).toContain('Google Gemini');
    expect(document.body.textContent).not.toContain(KEY);
    const put = fetchMock.mock.calls.find(([path]) => path === '/api/art/ai-key');
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({ provider: 'gemini', key: KEY });
  });

  it('explains a refused key, and says the PC draws for its accounts', async () => {
    mockApi({
      'GET /api/profile': () => ({ body: profile }),
      'GET /api/art': () => ({ body: overview('none', null) }),
      'PUT /api/art/ai-key': () => ({ status: 422, body: { error: 'ai-key-invalid', provider: 'openai' } }),
    });
    show('/profile', <ProfilePage />);
    fireEvent.change(await findDataId('art-key-form-key'), { target: { value: KEY } });
    fireEvent.submit(byDataId('art-key-form'));
    expect((await findDataId('art-key-error')).textContent).toContain('không nhận khoá');
    cleanup();

    mockApi({ 'GET /api/profile': () => ({ body: profile }), 'GET /api/art': () => ({ body: overview('pc', null) }) });
    show('/profile', <ProfilePage />);
    expect((await findDataId('art-engine-pc')).textContent).toContain('máy riêng');
    expect(document.querySelector('[data-id="art-key-form"]')).toBeNull();
    expect(byDataId('art-quota').textContent).toContain('0/20');
  });
});

describe('the timeline without a PC', () => {
  it('leads the draw button to the key form, keeps the upload, and shows an uploaded picture', async () => {
    let jobs: ArtJob[] = [];
    const fetchMock = mockApi({
      ...dashboardRoutes(EMPTY_SUMMARY),
      'GET /api/positions': () => ({ body: { items: [position] } }),
      'GET /api/art': () => ({ body: overview('none', null, jobs) }),
      'POST /api/art/uploads': () => {
        jobs = [{ id: 'up', kind: 'image', positionId: POSITION_ID, year: null, status: 'done', createdAt: '2026-11-29T08:00:00Z', error: null, fileUrl: '/api/art/files/up', mediaType: 'image/png' }];
        return { status: 201, body: { ...jobs[0], engine: 'upload' } };
      },
    });
    show('/', <HomePage />);
    const card = await findDataId('timeline-position');
    expect(card.querySelector('[data-id="art-draw"]')).toBeNull();
    expect(card.querySelector('[data-id="art-add-key"]')?.getAttribute('href')).toBe('/profile#art');
    const input = card.querySelector<HTMLInputElement>('[data-id="art-upload-input"]');
    if (!input) throw new Error('no upload input');
    fireEvent.change(input, { target: { files: [new File(['img'], 'mine.png', { type: 'image/png' })] } });
    await waitFor(() => expect(byDataId('art-picture').getAttribute('src')).toBe('/api/art/files/up'));
    const posted = fetchMock.mock.calls.find(([path]) => path === '/api/art/uploads');
    const form = (posted?.[1] as RequestInit).body;
    expect(form).toBeInstanceOf(FormData);
    expect((form as FormData).get('positionId')).toBe(POSITION_ID);
  });

  it('says why a drawing with the own key failed', async () => {
    const failed: ArtJob = { id: 'f', kind: 'image', positionId: POSITION_ID, year: null, status: 'failed', createdAt: '2026-11-29T08:00:00Z', error: 'ai-quota', fileUrl: null, mediaType: null };
    mockApi({
      ...dashboardRoutes(EMPTY_SUMMARY),
      'GET /api/positions': () => ({ body: { items: [position] } }),
      'GET /api/art': () => ({ body: overview('openai', { provider: 'openai', last4: 'WXYZ', createdAt: '2026-11-29T08:00:00Z' }, [failed]) }),
    });
    show('/', <HomePage />);
    expect((await findDataId('art-failed')).textContent).toContain('hết hạn mức');
    expect(byDataId('art-draw')).not.toBeNull();
  });
});
