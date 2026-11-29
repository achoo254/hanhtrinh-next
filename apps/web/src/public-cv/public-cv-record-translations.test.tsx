/**
 * Translations of the records on the public CV (a job's title and description, a project's or achievement's title and
 * description, a certification's name and issuer): the record forms edit them in a folded group and send them with the
 * originals, and the public CV shows the viewer's language field by field, the original wherever one is missing.
 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byDataId, findDataId, mockApi, show } from '../career-page-test-support';
import { readPublicCv } from '../career/public-cv-types';
import { readFieldTranslations } from '../career/translations';
import { CertificationsPage } from '../pages/certifications-page';
import { PositionsPage } from '../pages/positions-page';
import { localizeCv } from './localize-cv';
import { PublicCvPage } from './public-cv-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const name of ['hd_lang', 'hd_theme']) document.cookie = `${name}=; Max-Age=0; Path=/`;
  window.localStorage.clear();
});

const SIGNED_OUT = { 'GET /api/me': () => ({ body: { signedIn: false, signInAvailable: true, name: null, picture: null, email: null } }) };

const CV = {
  slug: 'lan-anh',
  displayName: 'Lan Anh',
  theme: 'paper',
  indexable: false,
  positions: [
    {
      title: 'Kỹ sư phần mềm',
      company: 'Công ty A',
      startDate: '2021-03-01',
      endDate: null,
      description: 'Làm API thanh toán.',
      translations: { en: { title: 'Software engineer', description: 'Built payment APIs.' }, 'zh-CN': { title: '软件工程师' } },
      achievements: [{ kind: 'project', title: 'Cổng thanh toán', description: 'Hai triệu người dùng.', achievedOn: null, translations: { en: { title: 'Payment gateway' } } }],
    },
  ],
  certifications: [{ name: 'Chứng chỉ tiếng Nhật N2', issuer: 'Quỹ Nhật Bản', issuedOn: null, translations: { en: { name: 'JLPT N2', issuer: 'The Japan Foundation' } } }],
};

const POSITION = {
  id: '11111111-1111-4111-8111-111111111111',
  company: 'Công ty A',
  title: 'Kỹ sư phần mềm',
  startDate: '2021-03-01',
  endDate: null,
  description: null,
  industry: null,
  leaveReason: null,
  estimated: false,
  translations: { en: { title: 'Software engineer' } },
  achievements: [],
};

const text = (selector: string): string | null | undefined => document.querySelector(selector)?.textContent;
const typeInto = (id: string, value: string): void => {
  fireEvent.change(byDataId(id), { target: { value } });
};
const sentBody = (fetchMock: ReturnType<typeof vi.fn>, method: string): unknown => {
  const call = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === method);
  return JSON.parse(String((call?.[1] as RequestInit).body));
};

describe('localizeCv', () => {
  it('replaces each translated field in the viewer’s language and keeps the original where one is missing', () => {
    const cv = readPublicCv(CV);
    const en = localizeCv(cv, 'en');
    expect(en.positions?.[0]).toMatchObject({ title: 'Software engineer', description: 'Built payment APIs.', company: 'Công ty A' });
    expect(en.positions?.[0]?.achievements?.[0]).toMatchObject({ title: 'Payment gateway', description: 'Hai triệu người dùng.' });
    expect(en.certifications?.[0]).toMatchObject({ name: 'JLPT N2', issuer: 'The Japan Foundation' });

    const zh = localizeCv(cv, 'zh-CN');
    expect(zh.positions?.[0]).toMatchObject({ title: '软件工程师', description: 'Làm API thanh toán.' });
    expect(zh.certifications?.[0]).toMatchObject({ name: 'Chứng chỉ tiếng Nhật N2', issuer: 'Quỹ Nhật Bản' });
    expect(localizeCv(cv, 'vi').positions?.[0]?.title).toBe('Kỹ sư phần mềm');
  });

  it('reads only the known languages and fields of each kind', () => {
    expect(readFieldTranslations({ en: { title: 'x', company: 'y' }, fr: { title: 'z' }, 'zh-CN': { title: ' ' } }, ['title', 'description'])).toEqual({ en: { title: 'x' } });
    expect(readFieldTranslations({ en: 'x' }, ['title'])).toBeNull();
    expect(readPublicCv({ ...CV, positions: [{ ...CV.positions[0], translations: 'odd' }] }).positions?.[0]?.translations).toBeNull();
  });
});

describe('public CV page', () => {
  it('shows jobs, projects and certifications in the viewer’s language, the original where a translation is missing', async () => {
    mockApi({ ...SIGNED_OUT, 'GET /api/public/lan-anh': () => ({ body: CV }) });
    show('/@lan-anh', <PublicCvPage slug="lan-anh" />);
    await findDataId('public-cv');
    expect(text('[data-id="public-cv-position"] .record-title')).toContain('Kỹ sư phần mềm');

    fireEvent.click(byDataId('lang-en'));
    await waitFor(() => expect(text('[data-id="public-cv-position"] .record-title')).toContain('Software engineer'));
    expect(text('[data-id="public-cv-position"] .record-desc')).toBe('Built payment APIs.');
    expect(text('.cv-achievement-title')).toBe('Payment gateway');
    expect(text('.cv-achievement-desc')).toBe('Hai triệu người dùng.');
    expect(text('.cv-cert-name')).toBe('JLPT N2');
    expect(text('.cv-cert-issuer')).toBe('The Japan Foundation');

    fireEvent.click(byDataId('lang-zh-CN'));
    await waitFor(() => expect(text('[data-id="public-cv-position"] .record-title')).toContain('软件工程师'));
    expect(text('[data-id="public-cv-position"] .record-desc')).toBe('Làm API thanh toán.');
    expect(text('.cv-achievement-title')).toBe('Cổng thanh toán');
    expect(text('.cv-cert-name')).toBe('Chứng chỉ tiếng Nhật N2');
  });
});

describe('record forms', () => {
  it('a job with a translation opens the group with it, and sends only the boxes changed, blank as null', async () => {
    const fetchMock = mockApi({
      'GET /api/positions': () => ({ body: { items: [POSITION] } }),
      [`PATCH /api/positions/${POSITION.id}`]: () => ({ body: POSITION }),
    });
    show('/positions', <PositionsPage />);
    fireEvent.click(await findDataId('position-edit'));
    expect((byDataId('position-form-translations') as HTMLDetailsElement).open).toBe(true);
    expect((byDataId('position-form-translations.en.title') as HTMLInputElement).value).toBe('Software engineer');

    typeInto('position-form-translations.en.title', '  ');
    typeInto('position-form-translations.zh-CN.description', ' 支付接口 ');
    fireEvent.click(byDataId('position-form-save'));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')).toBe(true));
    const sent = sentBody(fetchMock, 'PATCH') as { title: string; translations: unknown };
    expect(sent.title).toBe('Kỹ sư phần mềm');
    // Boxes left alone are not sent: the server keeps them, so a translation written meanwhile over MCP survives.
    expect(sent.translations).toEqual({ en: { title: null }, 'zh-CN': { description: '支付接口' } });
  });

  it('a certification without translations keeps the group folded, and a refused box shows its error', async () => {
    const fetchMock = mockApi({
      'GET /api/certifications': () => ({ body: { items: [] } }),
      'POST /api/certifications': () => ({ status: 400, body: { error: 'invalid-input', field: 'translations.en.issuer' } }),
    });
    show('/certifications', <CertificationsPage />);
    fireEvent.click(await findDataId('certification-add'));
    expect((byDataId('certification-form-translations') as HTMLDetailsElement).open).toBe(false);
    typeInto('certification-form-name', 'AWS SAA');
    typeInto('certification-form-translations.en.name', 'AWS Solutions Architect');
    fireEvent.click(byDataId('certification-form-save'));
    expect(await findDataId('certification-form-translations.en.issuer-error')).not.toBeNull();
    expect((byDataId('certification-form-translations') as HTMLDetailsElement).open).toBe(true);
    expect(sentBody(fetchMock, 'POST')).toEqual({
      name: 'AWS SAA',
      issuer: null,
      issuedOn: null,
      translations: { en: { name: 'AWS Solutions Architect' } },
    });
  });
});
