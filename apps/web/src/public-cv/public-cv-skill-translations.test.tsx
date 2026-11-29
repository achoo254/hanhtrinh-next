/**
 * Translations of a skill's name: the skill form edits them in the folded group and sends them with the original, and
 * the public CV (on screen and in print, the same page) shows each name in the viewer's language, the original where
 * one is missing, sorted within a band by the name shown.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, findDataId, mockApi, show } from '../career-page-test-support';
import { readPublicCv } from '../career/public-cv-types';
import { SkillsPage } from '../pages/records-pages';
import { localizeCv } from './localize-cv';
import { PublicCvPage } from './public-cv-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const name of ['hd_lang', 'hd_theme']) document.cookie = `${name}=; Max-Age=0; Path=/`;
  window.localStorage.clear();
});

const SIGNED_OUT = { 'GET /api/me': () => ({ body: { signedIn: false, signInAvailable: true, name: null, picture: null, email: null } }) };

// One band: "Agile" sorts first by its Vietnamese name and last by its English one ("Zen agile"), so the order shown
// follows the language shown; in zh-CN it has no translation and keeps the original.
const CV = {
  slug: 'lan-anh',
  displayName: 'Lan Anh',
  theme: 'paper',
  indexable: false,
  skills: [
    { name: 'Quản lý dự án', level: 4, translations: { en: { name: 'Project management' }, 'zh-CN': { name: '项目管理' } } },
    { name: 'Giao tiếp', level: 4, translations: { en: { name: 'Communication' } } },
    { name: 'Agile', level: 4, translations: { en: { name: 'Zen agile' } } },
  ],
};

const SKILL = { id: '11111111-1111-4111-8111-111111111111', name: 'Quản lý dự án', startedYear: null, level: 3, translations: { en: { name: 'Project management' } } };

const chipNames = (): string[] => [...document.querySelectorAll('.cv-chip-name')].map((el) => el.textContent ?? '');
const sentBody = (fetchMock: ReturnType<typeof vi.fn>, method: string): unknown => {
  const call = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === method);
  return JSON.parse(String((call?.[1] as RequestInit).body));
};

describe('localizeCv', () => {
  it('names each skill in the viewer’s language and keeps the original where a translation is missing', () => {
    const cv = readPublicCv(CV);
    expect(localizeCv(cv, 'en').skills?.map((s) => s.name)).toEqual(['Project management', 'Communication', 'Zen agile']);
    expect(localizeCv(cv, 'zh-CN').skills?.map((s) => s.name)).toEqual(['项目管理', 'Giao tiếp', 'Agile']);
    expect(localizeCv(cv, 'vi').skills?.map((s) => s.name)).toEqual(['Quản lý dự án', 'Giao tiếp', 'Agile']);
  });

  it('reads only the known languages and the name', () => {
    const cv = readPublicCv({ ...CV, skills: [{ name: 'Go', level: 3, translations: { en: { name: 'Golang', level: 'x' }, fr: { name: 'Go FR' }, 'zh-CN': { name: ' ' } } }] });
    expect(cv.skills?.[0]?.translations).toEqual({ en: { name: 'Golang' } });
    expect(readPublicCv({ ...CV, skills: [{ name: 'Go', level: 3, translations: 'odd' }] }).skills?.[0]?.translations).toBeNull();
  });
});

describe('public CV page', () => {
  it('shows the skills in the viewer’s language, sorted within the band by the name shown', async () => {
    mockApi({ ...SIGNED_OUT, 'GET /api/public/lan-anh': () => ({ body: CV }) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    await findDataId('public-cv');
    expect(chipNames()).toEqual(['Agile', 'Giao tiếp', 'Quản lý dự án']);

    fireEvent.click(byDataId('lang-en'));
    await waitFor(() => expect(chipNames()).toEqual(['Communication', 'Project management', 'Zen agile']));

    fireEvent.click(byDataId('lang-zh-CN'));
    await waitFor(() => expect(chipNames()).toContain('项目管理'));
    expect(chipNames()).toHaveLength(3);
    expect(chipNames()).toEqual(expect.arrayContaining(['Agile', 'Giao tiếp']));
  });
});

describe('skill form', () => {
  it('a skill with a translation opens the group with it, and sends every box, blank as null', async () => {
    const fetchMock = mockApi({
      'GET /api/skills': () => ({ body: { items: [SKILL] } }),
      [`PATCH /api/skills/${SKILL.id}`]: () => ({ body: SKILL }),
    });
    show('/skills', <SkillsPage />);
    fireEvent.click(await findDataId('skill-edit'));
    expect((byDataId('skill-form-translations') as HTMLDetailsElement).open).toBe(true);
    expect((byDataId('skill-form-translations.en.name') as HTMLInputElement).value).toBe('Project management');

    fireEvent.change(byDataId('skill-form-translations.en.name'), { target: { value: ' ' } });
    fireEvent.change(byDataId('skill-form-translations.zh-CN.name'), { target: { value: ' 项目管理 ' } });
    fireEvent.click(byDataId('skill-form-save'));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')).toBe(true));
    expect(sentBody(fetchMock, 'PATCH')).toEqual({ name: 'Quản lý dự án', startedYear: null, level: 3, translations: { en: { name: null }, 'zh-CN': { name: '项目管理' } } });
  });

  it('a skill without translations keeps the group folded, and a refused box shows its error', async () => {
    mockApi({
      'GET /api/skills': () => ({ body: { items: [] } }),
      'POST /api/skills': () => ({ status: 400, body: { error: 'invalid-input', field: 'translations.zh-CN.name' } }),
    });
    show('/skills', <SkillsPage />);
    fireEvent.click(await findDataId('skill-add'));
    expect((byDataId('skill-form-translations') as HTMLDetailsElement).open).toBe(false);
    fireEvent.change(byDataId('skill-form-name'), { target: { value: 'Go' } });
    fireEvent.click(byDataId('skill-form-save'));
    expect(await findDataId('skill-form-translations.zh-CN.name-error')).not.toBeNull();
    expect((byDataId('skill-form-translations') as HTMLDetailsElement).open).toBe(true);
  });
});
