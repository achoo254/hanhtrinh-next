/**
 * Translations of the headline and bio: the profile form edits the English and Chinese versions and sends them with
 * the originals, and the public CV shows the viewer's language, falling back to the original when one is missing.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, findDataId, mockApi, show } from '../career-page-test-support';
import { localized, readTranslations } from '../career/translations';
import { ProfilePage } from '../pages/profile-page';
import { PublicCvPage } from './public-cv-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const name of ['hd_lang', 'hd_theme']) document.cookie = `${name}=; Max-Age=0; Path=/`;
  window.localStorage.clear();
});

const SIGNED_OUT = { 'GET /api/me': () => ({ body: { signedIn: false, signInAvailable: true, name: null, picture: null, email: null } }) };

const PROFILE = {
  slug: 'lan-anh',
  displayName: 'Lan Anh',
  headline: 'Kỹ sư backend',
  bio: 'Tám năm làm thanh toán.',
  headlineTranslations: { en: 'Backend engineer' },
  bioTranslations: null,
  cvPublic: true,
  showBio: true,
  showPositions: false,
  showAchievements: false,
  showSkills: false,
  showCertifications: false,
  showArt: false,
  cvTheme: 'paper',
  cvIndexable: false,
};

const CV = {
  slug: 'lan-anh',
  displayName: 'Lan Anh',
  theme: 'paper',
  indexable: false,
  headline: 'Kỹ sư backend',
  bio: 'Tám năm làm thanh toán.',
  headlineTranslations: { en: 'Backend engineer', 'zh-CN': '后端工程师' },
  bioTranslations: { en: 'Eight years on payments.' },
};

/** The bio paragraph (the section around it also carries its index and title). */
const bioText = (): string | null | undefined => byDataId('public-cv-bio').querySelector('.cv-bio')?.textContent;
const input = (id: string): HTMLInputElement => byDataId(id) as HTMLInputElement;
const typeInto = (id: string, value: string): void => {
  fireEvent.change(byDataId(id), { target: { value } });
};

describe('translations helpers', () => {
  it('pick the viewer’s language, else the original', () => {
    expect(localized('Gốc', { en: 'Original' }, 'en')).toBe('Original');
    expect(localized('Gốc', { en: 'Original' }, 'zh-CN')).toBe('Gốc');
    expect(localized('Gốc', { en: 'Original' }, 'vi')).toBe('Gốc');
    expect(localized(null, null, 'en')).toBeNull();
    expect(readTranslations({ en: 'x', fr: 'y', 'zh-CN': 3 })).toEqual({ en: 'x' });
    expect(readTranslations('x')).toBeNull();
  });
});

describe('profile form', () => {
  it('shows the saved translations and sends every language with the originals, blank as null', async () => {
    const fetchMock = mockApi({
      'GET /api/profile': () => ({ body: PROFILE }),
      'PUT /api/profile': () => ({ body: PROFILE }),
      'GET /api/art': () => ({ status: 503, body: {} }),
    });
    show('/profile', <ProfilePage />);
    await findDataId('profile-translations');
    expect(input('profile-form-headlineTranslations.en').value).toBe('Backend engineer');
    expect(input('profile-form-bioTranslations.en').value).toBe('');

    typeInto('profile-form-headlineTranslations.en', '  ');
    typeInto('profile-form-headlineTranslations.zh-CN', '后端工程师');
    typeInto('profile-form-bioTranslations.en', ' Eight years on payments. ');
    fireEvent.click(byDataId('profile-form-save'));
    await findDataId('profile-saved');

    const put = fetchMock.mock.calls.find(([path, init]) => path === '/api/profile' && (init as RequestInit | undefined)?.method === 'PUT');
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({
      displayName: 'Lan Anh',
      headline: 'Kỹ sư backend',
      bio: 'Tám năm làm thanh toán.',
      headlineTranslations: { en: null, 'zh-CN': '后端工程师' },
      bioTranslations: { en: 'Eight years on payments.', 'zh-CN': null },
    });
  });

  it('puts a server refusal of one translation under its box', async () => {
    mockApi({
      'GET /api/profile': () => ({ body: PROFILE }),
      'PUT /api/profile': () => ({ status: 400, body: { error: 'invalid-input', field: 'bioTranslations.zh-CN' } }),
      'GET /api/art': () => ({ status: 503, body: {} }),
    });
    show('/profile', <ProfilePage />);
    await findDataId('profile-translations');
    fireEvent.click(byDataId('profile-form-save'));
    expect(await findDataId('profile-form-bioTranslations.zh-CN-error')).not.toBeNull();
  });
});

describe('public CV page', () => {
  it('shows the original in Vietnamese, the translation in the viewer’s language, the original where one is missing', async () => {
    mockApi({ ...SIGNED_OUT, 'GET /api/public/lan-anh': () => ({ body: CV }) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    await findDataId('public-cv');
    expect(byDataId('public-cv-headline').textContent).toBe('Kỹ sư backend');
    expect(bioText()).toBe('Tám năm làm thanh toán.');

    fireEvent.click(byDataId('lang-en'));
    await waitFor(() => expect(byDataId('public-cv-headline').textContent).toBe('Backend engineer'));
    expect(bioText()).toBe('Eight years on payments.');

    fireEvent.click(byDataId('lang-zh-CN'));
    await waitFor(() => expect(byDataId('public-cv-headline').textContent).toBe('后端工程师'));
    // No Chinese bio: the original shows.
    expect(bioText()).toBe('Tám năm làm thanh toán.');
  });

  it('shows the originals when the CV carries no translations at all', async () => {
    mockApi({ ...SIGNED_OUT, 'GET /api/public/lan-anh': () => ({ body: { ...CV, headlineTranslations: null, bioTranslations: undefined } }) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    await findDataId('public-cv');
    fireEvent.click(byDataId('lang-en'));
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(byDataId('public-cv-headline').textContent).toBe('Kỹ sư backend');
    expect(bioText()).toBe('Tám năm làm thanh toán.');
  });
});
