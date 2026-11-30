/**
 * /cv-review: the preview in each language, approval only once every finding is confirmed and for the version shown,
 * blocked findings, and the banned terms. Then what the job form sends about the CV, and the settings' own rules.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, findDataId, mockApi, show } from '../career-page-test-support';
import { PositionsPage } from '../pages/positions-page';
import { ProfilePage } from '../pages/profile-page';
import { CvReviewPage } from './cv-review-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const finding = (id: string, level: string, rule: string) => ({ id, level, rule, item: 'Dự án A', field: 'description', locale: 'en', matches: ['Redis'] });
const REVIEW = {
  cv: {
    slug: 'lan-anh',
    displayName: 'Lan Anh',
    theme: 'paper',
    indexable: false,
    positions: [
      {
        title: 'Kỹ sư',
        company: 'A',
        startDate: '2020-01-01',
        endDate: null,
        description: null,
        translations: { en: { title: 'Engineer' }, 'zh-CN': { title: '工程师' } },
        pictureUrl: '/api/art/files/22222222-2222-4222-8222-222222222222',
      },
    ],
  },
  version: 'v1',
  findings: [finding('f1', 'confirm', 'technology'), finding('f2', 'confirm', 'figure')],
  bannedTerms: ['Sao Băng'],
  approved: false,
  approvedAt: null,
  upToDate: false,
  cvPublic: false,
  live: false,
};

const bodyOf = (fetchMock: ReturnType<typeof vi.fn>, path: string, method: string): unknown => {
  const sent = fetchMock.mock.calls.find(([url, init]) => url === path && (init as RequestInit | undefined)?.method === method);
  return sent ? JSON.parse(String((sent[1] as RequestInit).body)) : undefined;
};
const button = (id: string): HTMLButtonElement => {
  const element = byDataId(id);
  if (!(element instanceof HTMLButtonElement)) throw new Error(`${id} is not a button`);
  return element;
};

describe('the review page', () => {
  it('previews each language, with the owner’s picture and no PDF button', async () => {
    mockApi({ 'GET /api/cv-review': () => ({ body: REVIEW }) });
    show('/cv-review', <CvReviewPage />);
    const preview = await findDataId('cv-review-preview');
    for (const [language, title] of [['vi', 'Kỹ sư'], ['en', 'Engineer'], ['zh-CN', '工程师']] as const) {
      fireEvent.click(byDataId(`cv-preview-${language}`));
      expect(preview.textContent).toContain(title);
    }
    expect(byDataId('public-cv-picture').getAttribute('src')).toBe(REVIEW.cv.positions[0]?.pictureUrl);
    expect(document.querySelector('[data-id="public-cv-print"]')).toBeNull();
  });

  it('approves the version shown, only once each finding is confirmed', async () => {
    let approved = false;
    const fetchMock = mockApi({
      'GET /api/cv-review': () => ({ body: approved ? { ...REVIEW, approved: true, upToDate: true } : REVIEW }),
      'POST /api/cv-review/approve': () => {
        approved = true;
        return { body: { ...REVIEW, approved: true, upToDate: true } };
      },
    });
    show('/cv-review', <CvReviewPage />);
    await findDataId('cv-approve-form');
    expect(byDataId('cv-review-confirm').textContent).toContain('Redis');
    fireEvent.click(byDataId('cv-approve-form-f1'));
    expect(button('cv-approve-form-save').disabled).toBe(true);
    fireEvent.click(byDataId('cv-approve-form-f2'));
    expect(button('cv-approve-form-save').disabled).toBe(false);
    fireEvent.click(byDataId('cv-approve-form-save'));
    await waitFor(() => expect(byDataId('cv-review-status').textContent).toContain('đã được duyệt'));
    expect(bodyOf(fetchMock, '/api/cv-review/approve', 'POST')).toEqual({ version: 'v1', confirmed: ['f1', 'f2'] });
  });

  it('does not approve while something must be fixed, and warns when approving would open the page', async () => {
    mockApi({ 'GET /api/cv-review': () => ({ body: { ...REVIEW, findings: [finding('b1', 'block', 'banned')], cvPublic: true } }) });
    show('/cv-review', <CvReviewPage />);
    expect((await findDataId('cv-review-blocking')).textContent).toContain('Từ bạn đã cấm');
    expect(button('cv-approve-form-save').disabled).toBe(true);
    expect(byDataId('cv-review-status').textContent).toContain('mở ngay');
  });

  it('saves the banned terms, one per line', async () => {
    const fetchMock = mockApi({ 'GET /api/cv-review': () => ({ body: REVIEW }), 'PUT /api/cv-review/banned-terms': () => ({ body: REVIEW }) });
    show('/cv-review', <CvReviewPage />);
    fireEvent.change(await findDataId('cv-banned-form-bannedTerms'), { target: { value: 'Sao Băng\n\n  Hải Đăng ' } });
    fireEvent.click(byDataId('cv-banned-form-save'));
    await waitFor(() => expect(bodyOf(fetchMock, '/api/cv-review/banned-terms', 'PUT')).toEqual({ bannedTerms: ['Sao Băng', 'Hải Đăng'] }));
  });
});

describe('the job form', () => {
  const JOB = {
    id: 'p1',
    company: 'A',
    title: 'Kỹ sư',
    startDate: '2020-01-01',
    endDate: null,
    description: null,
    industry: null,
    leaveReason: null,
    estimated: false,
    translations: null,
    cvShown: false,
    cvText: { title: 'Chung', description: null, translations: { en: { title: 'General' } } },
    achievements: [],
  };
  const open = async () => {
    const fetchMock = mockApi({ 'GET /api/positions': () => ({ body: { items: [JOB] } }), 'PATCH /api/positions/p1': () => ({ body: JOB }) });
    show('/positions', <PositionsPage />);
    fireEvent.click(await findDataId('position-edit'));
    await findDataId('position-form');
    return fetchMock;
  };
  const save = () => fireEvent.click(byDataId('position-form-save'));

  it('sends nothing about the CV when nothing there changed', async () => {
    const fetchMock = await open();
    save();
    await waitFor(() => expect(bodyOf(fetchMock, '/api/positions/p1', 'PATCH')).toBeDefined());
    const body = bodyOf(fetchMock, '/api/positions/p1', 'PATCH');
    expect(body).not.toHaveProperty('cvShown');
    expect(body).not.toHaveProperty('cvText');
  });

  it('sends the pick and the whole CV text, and asks for its title', async () => {
    const fetchMock = await open();
    fireEvent.click(byDataId('position-form-cvShown'));
    fireEvent.change(byDataId('position-form-cvText.title'), { target: { value: '' } });
    save();
    await findDataId('position-form-cvText.title-error');
    expect(bodyOf(fetchMock, '/api/positions/p1', 'PATCH')).toBeUndefined();
    fireEvent.change(byDataId('position-form-cvText.title'), { target: { value: 'Mới' } });
    fireEvent.change(byDataId('position-form-cvText.translations.zh-CN.description'), { target: { value: '说明' } });
    save();
    await waitFor(() =>
      expect(bodyOf(fetchMock, '/api/positions/p1', 'PATCH')).toMatchObject({
        cvShown: true,
        cvText: { title: 'Mới', description: null, translations: { en: { title: 'General' }, 'zh-CN': { description: '说明' } } },
      }),
    );
  });
});

it('the settings leave the page switch out unless it was changed, and say why it cannot be turned on', async () => {
  const PROFILE = { slug: 'lan-anh', displayName: 'Lan', headline: null, bio: null, cvPublic: false, cvTheme: 'paper', cvIndexable: false };
  const fetchMock = mockApi({
    'GET /api/profile': () => ({ body: PROFILE }),
    'PUT /api/profile': (body) => (typeof body === 'object' && body !== null && 'cvPublic' in body ? { status: 409, body: { error: 'cv-not-approved' } } : { body: PROFILE }),
  });
  show('/profile', <ProfilePage />);
  expect((await findDataId('public-cv-review-link')).getAttribute('href')).toBe('/cv-review');
  fireEvent.click(byDataId('public-cv-form-save'));
  await findDataId('public-cv-saved');
  expect(bodyOf(fetchMock, '/api/profile', 'PUT')).not.toHaveProperty('cvPublic');
  fireEvent.click(byDataId('public-cv-form-cvPublic'));
  fireEvent.click(byDataId('public-cv-form-save'));
  expect((await findDataId('public-cv-form-error')).textContent).toContain('chưa được duyệt');
});

describe('a profile page left open', () => {
  const PROFILE = { slug: 'lan-anh', displayName: 'Lan', headline: null, bio: null, headlineTranslations: { en: 'Old EN' }, cvPublic: true, cvTheme: 'paper', cvIndexable: false };
  const putBodies = (fetchMock: ReturnType<typeof vi.fn>): unknown[] =>
    fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT').map(([, init]) => JSON.parse(String((init as RequestInit).body)));

  it('never sends back a switch, address or translation changed elsewhere', async () => {
    let stored: Record<string, unknown> = PROFILE;
    const fetchMock = mockApi({
      'GET /api/profile': () => ({ body: stored }),
      'PUT /api/profile': (body) => {
        stored = { ...stored, ...(body as object), headlineTranslations: null };
        return { body: stored };
      },
    });
    show('/profile', <ProfilePage />);
    await findDataId('public-cv-form');
    // Elsewhere: the CV turned off, its address changed and a translation removed.
    stored = { ...PROFILE, cvPublic: false, slug: 'moved-away', headlineTranslations: null };
    fireEvent.click(byDataId('profile-form-save'));
    await waitFor(() => expect(byDataId('public-cv-link').textContent).toContain('moved-away'));
    fireEvent.click(byDataId('public-cv-form-theme-ink'));
    fireEvent.click(byDataId('public-cv-form-save'));
    await findDataId('public-cv-saved');
    fireEvent.click(byDataId('profile-form-save'));
    await waitFor(() => expect(putBodies(fetchMock)).toHaveLength(3));
    const untouched = { headlineTranslations: {}, bioTranslations: {} };
    expect(putBodies(fetchMock)).toEqual([untouched, { cvTheme: 'ink' }, untouched]);
  });

  it('always sends an "off", even before the page has reloaded after the "on"', async () => {
    const off = { ...PROFILE, cvPublic: false };
    const fetchMock = mockApi({
      // The reload after a save answers the old state, as a slow one would look.
      'GET /api/profile': () => ({ body: off }),
      'PUT /api/profile': (body) => ({ body: { ...off, ...(body as object) } }),
    });
    show('/profile', <ProfilePage />);
    await findDataId('public-cv-form');
    fireEvent.click(byDataId('public-cv-form-cvPublic'));
    fireEvent.click(byDataId('public-cv-form-cvPublic'));
    fireEvent.click(byDataId('public-cv-form-save'));
    await waitFor(() => expect(putBodies(fetchMock)).toEqual([{ cvPublic: false }]));
  });
});
