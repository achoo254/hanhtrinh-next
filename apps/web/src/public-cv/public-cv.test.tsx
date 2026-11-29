/**
 * The public CV on the web: its settings on /profile send every choice in one PUT, the page `/@slug` shows exactly
 * the sections its JSON carries (and a neutral message for a 404), prints on `?print=1`, carries a QR code back to
 * itself, and the `/:handle` route sends `@…` to it and anything else to the 404 page.
 */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AccountProvider } from '../account';
import { byDataId, findDataId, mockApi, show } from '../career-page-test-support';
import { MoneyVisibilityProvider } from '../career/money-visibility';
import { I18nProvider } from '../i18n';
import { Layout } from '../layout';
import { ProfilePage } from '../pages/profile-page';
import { HandleRoute } from './handle-route';
import { PublicCvPage } from './public-cv-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SIGNED_OUT = { signedIn: false, signInAvailable: true, name: null, picture: null, email: null };
const signedOut = { 'GET /api/me': () => ({ body: SIGNED_OUT }) };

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

const FULL_CV = {
  slug: 'lan-anh',
  displayName: 'Lan Anh',
  theme: 'ink',
  indexable: false,
  headline: 'Kỹ sư backend',
  bio: 'Tám năm làm hệ thống thanh toán.',
  positions: [
    {
      title: 'Trưởng nhóm',
      company: 'Công ty B',
      startDate: '2023-05-01',
      endDate: null,
      description: 'Dẫn nhóm năm người.',
      achievements: [{ kind: 'project', title: 'Cổng thanh toán mới', description: 'Giảm lỗi giao dịch.', achievedOn: '2024-02-01' }],
      pictureUrl: '/api/public/lan-anh/art/22222222-2222-4222-8222-222222222222',
    },
    { title: 'Kỹ sư', company: 'Công ty A', startDate: '2019-03-01', endDate: '2023-04-30', description: null, achievements: [] },
  ],
  skills: [{ name: 'Go', level: 4 }],
  certifications: [{ name: 'AWS SAA', issuer: 'Amazon', issuedOn: '2022-06-15' }],
};

const cvRoute = (body: unknown, status = 200) => ({ 'GET /api/public/lan-anh': () => ({ status, body }) });

describe('public CV settings', () => {
  it('saves every choice in one PUT and shows the page link', async () => {
    const fetchMock = mockApi({
      'GET /api/profile': () => ({ body: PROFILE }),
      'PUT /api/profile': (body) => ({ body: { ...PROFILE, ...(body as object) } }),
      'GET /api/art': () => ({ status: 503, body: { error: 'generic' } }),
    });
    show('/profile', <ProfilePage />);
    await findDataId('public-cv-form');
    expect(byDataId('public-cv-link').textContent).toBe(`${window.location.origin}/@lan-anh`);
    expect(byDataId('public-cv-view').getAttribute('href')).toBe('/@lan-anh');
    expect(byDataId('public-cv-never').textContent).toContain('nhật ký');

    fireEvent.click(byDataId('public-cv-form-cvPublic'));
    fireEvent.click(byDataId('public-cv-form-showSkills'));
    fireEvent.click(byDataId('public-cv-form-showBio'));
    fireEvent.click(byDataId('public-cv-form-theme-ink'));
    fireEvent.click(byDataId('public-cv-form-cvIndexable'));
    fireEvent.click(byDataId('public-cv-form-save'));

    await findDataId('public-cv-saved');
    const put = fetchMock.mock.calls.find(([path, init]) => path === '/api/profile' && (init as RequestInit | undefined)?.method === 'PUT');
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({
      cvPublic: true,
      cvIndexable: true,
      cvTheme: 'ink',
      showBio: false,
      showPositions: true,
      showAchievements: false,
      showSkills: true,
      showCertifications: false,
      showArt: false,
    });
  });

  it('copies the link', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    mockApi({ 'GET /api/profile': () => ({ body: PROFILE }), 'GET /api/art': () => ({ status: 503, body: {} }) });
    show('/profile', <ProfilePage />);
    fireEvent.click(await findDataId('public-cv-copy'));
    await waitFor(() => expect(byDataId('public-cv-copy-note').textContent).toBe('Đã chép đường dẫn.'));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/@lan-anh`);
  });
});

describe('public CV page', () => {
  it('shows every section the JSON carries, newest job first, in the owner’s theme, signed out', async () => {
    mockApi({ ...signedOut, ...cvRoute(FULL_CV) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    const page = await findDataId('public-cv');
    expect(page.dataset.cvTheme).toBe('ink');
    expect(page.querySelector('h1')?.textContent).toBe('Lan Anh');
    expect(byDataId('public-cv-headline').textContent).toBe('Kỹ sư backend');
    expect(byDataId('public-cv-bio').textContent).toContain('Tám năm');

    const jobs = [...page.querySelectorAll('[data-id="public-cv-position"]')];
    expect(jobs.map((job) => job.querySelector('h3')?.textContent)).toEqual(['Trưởng nhóm · Công ty B', 'Kỹ sư · Công ty A']);
    expect(jobs[0]?.querySelector('[data-id="public-cv-picture"]')?.getAttribute('src')).toBe(FULL_CV.positions[0]?.pictureUrl);
    expect(jobs[1]?.querySelector('[data-id="timeline-visual"]')).not.toBeNull();
    expect(byDataId('public-cv-achievements').textContent).toContain('Cổng thanh toán mới');
    expect(byDataId('public-cv-skills').textContent).toContain('Go');
    const cert = byDataId('public-cv-certifications').querySelector('.cv-cert');
    expect(cert?.querySelector('.cv-cert-name')?.textContent).toBe('AWS SAA');
    expect(cert?.querySelector('.cv-cert-issuer')?.textContent).toBe('Amazon');
    expect(byDataId('public-cv-stats').textContent).toContain('2');
    expect(byDataId('public-cv-band-expert').querySelector('.cv-chip')).not.toBeNull();
    expect(document.querySelector('[data-id="public-cv-empty"]')).toBeNull();
    // No amount anywhere on the page.
    expect(page.textContent).not.toMatch(/₫|VND/);
  });

  it('shows nothing for the sections the JSON leaves out', async () => {
    mockApi({ ...signedOut, ...cvRoute({ slug: 'lan-anh', displayName: null, theme: 'paper', indexable: false }) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    const page = await findDataId('public-cv');
    expect(page.dataset.cvTheme).toBe('paper');
    expect(page.querySelector('h1')?.textContent).toBe('lan-anh');
    for (const id of ['headline', 'bio', 'positions', 'skills', 'certifications', 'position']) {
      expect(document.querySelector(`[data-id="public-cv-${id}"]`), id).toBeNull();
    }
    expect(byDataId('public-cv-empty')).not.toBeNull();
  });

  it('answers a 404 with a message that does not say whether the page exists', async () => {
    mockApi({ ...signedOut, ...cvRoute({ error: 'not-found' }, 404) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    expect((await findDataId('public-cv-missing')).textContent).toContain('Không có trang CV này');
  });

  it('does not ask the server about an address that cannot be a slug', async () => {
    const fetchMock = mockApi(signedOut);
    show('/@Bad_Slug', <PublicCvPage slug="Bad_Slug" />);
    await findDataId('public-cv-missing');
    expect(fetchMock.mock.calls.some(([path]) => String(path).startsWith('/api/public/'))).toBe(false);
  });

  it('opens the print dialog once on ?print=1, and from the PDF button', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    mockApi({ ...signedOut, ...cvRoute(FULL_CV) });
    show('/@lan-anh?print=1', <PublicCvPage slug="lan-anh" />);
    await findDataId('public-cv');
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    fireEvent.click(byDataId('public-cv-print'));
    expect(print).toHaveBeenCalledTimes(2);
  });

  it('does not print without ?print=1', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    mockApi({ ...signedOut, ...cvRoute(FULL_CV) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    await findDataId('public-cv');
    expect(print).not.toHaveBeenCalled();
  });

  it('carries a QR code of the page link for the printed copy', async () => {
    mockApi({ ...signedOut, ...cvRoute(FULL_CV) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    const qr = await findDataId('public-cv-qr');
    const url = `${window.location.origin}/@lan-anh`;
    const svg = qr.querySelector('svg');
    expect(svg?.getAttribute('aria-label')).toContain(url);
    expect(svg?.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(qr.textContent).toContain(url);
  });
});

describe('/:handle route', () => {
  const at = (path: string): void => {
    render(
      <I18nProvider>
        <AccountProvider>
          <MoneyVisibilityProvider>
            <MemoryRouter initialEntries={[path]}>
              <Layout>
                <Routes>
                  <Route path="/profile" element={<p data-id="static-profile">profile</p>} />
                  <Route path="/:handle" element={<HandleRoute />} />
                  <Route path="*" element={<p data-id="catch-all">404</p>} />
                </Routes>
              </Layout>
            </MemoryRouter>
          </MoneyVisibilityProvider>
        </AccountProvider>
      </I18nProvider>,
    );
  };

  it('shows the public CV for /@slug', async () => {
    mockApi({ ...signedOut, ...cvRoute(FULL_CV) });
    at('/@lan-anh');
    expect((await findDataId('public-cv')).querySelector('h1')?.textContent).toBe('Lan Anh');
  });

  it('shows the 404 page for any other single segment, and keeps static routes first', async () => {
    mockApi(signedOut);
    at('/lan-anh');
    await findDataId('not-found');
    cleanup();
    at('/profile');
    await findDataId('static-profile');
  });
});
