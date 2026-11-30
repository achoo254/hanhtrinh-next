/** What the check of a CV finds before approval, in each language, and what it leaves alone. */
import { describe, expect, it } from 'vitest';
import { checkCv, CV_TEXT_MAX, type CvRule } from './cv-check';
import type { CvContent } from './cv-content';

const EMPTY: CvContent = { slug: 'lan-anh', displayName: 'Lan Anh', theme: 'paper', indexable: false };
const withBio = (bio: string): CvContent => ({ ...EMPTY, about: { headline: null, bio, headlineTranslations: null, bioTranslations: null } });
const rulesOf = (bio: string, banned: string[] = []): CvRule[] => checkCv(withBio(bio), banned).map((f) => f.rule);

describe('findings that block', () => {
  it.each([
    'Máy ở 10.1.2.3 nhé',
    'Dải 192.0.2.0/24',
    'Cổng 203.0.113.7:8080.',
    'fe80::1ff:fe23:4567:890a',
    'Địa chỉ 2001:db8::1: cổng phụ',
    'Vào db01.corp để xem',
    'Xem https://gitlab.example.vn/app',
    'api-staging.example.com',
    'chạy ở localhost:3000',
    '１９２.０.２.１',
  ])('address: %s', (text) => expect(rulesOf(text)).toContain('address'));

  it.each(['-----BEGIN CERTIFICATE-----', 'mật khẩu là abc12345', '0123456789abcdef0123456789abcdef', 'aB3'.repeat(12)])('secret: %s', (text) =>
    expect(rulesOf(text)).toContain('secret'),
  );

  it('finds a banned term whatever its case, accents, spacing or hidden characters, as a whole word', () => {
    const terms = ['Sao Băng', 'AI'];
    for (const text of ['Làm SAO BĂNG.', 'lam sao bang', 'Sao  Băng', 'S​ao Băng', '开发了Sao Băng平台']) {
      expect(checkCv(withBio(text), terms)[0], text).toMatchObject({ level: 'block', rule: 'banned', matches: ['Sao Băng'] });
    }
    expect(rulesOf('Viết email hằng ngày', terms)).toEqual([]);
  });

  it('covers every place and language, skills and the address included', () => {
    const cv: CvContent = {
      ...EMPTY,
      slug: 'saobang',
      displayName: 'Saobang',
      about: { headline: 'saobang', bio: 'saobang', headlineTranslations: { en: 'saobang' }, bioTranslations: { 'zh-CN': 'saobang' } },
      positions: [
        {
          id: 'p',
          usesCvText: false,
          company: 'saobang',
          startDate: '2020-01-01',
          endDate: null,
          title: 'saobang',
          description: 'saobang',
          translations: { en: { title: 'saobang', description: 'saobang' }, 'zh-CN': { title: 'saobang' } },
          achievements: [{ id: 'a', usesCvText: false, kind: 'project', achievedOn: null, title: 'saobang', description: null, translations: { 'zh-CN': { description: 'saobang' } } }],
        },
      ],
      skills: [{ id: 's', name: 'saobang', level: 3, translations: { en: { name: 'saobang' } } }],
      certifications: [{ id: 'c', name: 'saobang', issuer: 'saobang', issuedOn: null, translations: { en: { issuer: 'saobang' } } }],
    };
    const found = checkCv(cv, ['saobang']);
    // Profile 6, job 6, project 2, skill 2, certification 3.
    expect(found).toHaveLength(19);
    expect(new Set(found.map((f) => f.id)).size).toBe(found.length);
  });
});

describe('findings to confirm', () => {
  it.each<[CvRule, string]>([
    ['technology', 'Viết bằng Vue3 và Node.js'],
    ['technology', 'Agent viết bằng Go'],
    ['technology', 'Dùng C# và .NET'],
    ['technology', '使用MongoDB开发'],
    ['architecture', 'Thiết kế cơ sở dữ liệu'],
    ['architecture', 'Added full-text search'],
    ['architecture', '负责后端开发'],
    ['figure', 'Phục vụ 30.000 khách hàng'],
    ['figure', 'Giảm 5% chi phí'],
    ['figure', 'Hơn 250 mẫu'],
    ['figure', 'Served 2000 users'],
    ['figure', 'Hai triệu người dùng'],
    ['figure', 'Moved millions of mailboxes'],
    ['figure', '成本降低三成'],
    ['internal', 'Công cụ nội bộ'],
    ['internal', 'Tracks suspicious logins'],
    ['internal', '内部管理后台'],
  ])('%s: %s', (rule, text) => {
    const found = checkCv(withBio(text), []);
    expect(found.map((f) => f.rule)).toContain(rule);
    expect(found.every((f) => f.level === 'confirm')).toBe(true);
  });

  it.each([
    'Kỹ sư phần mềm với hơn 14 năm đi làm, bắt đầu từ 2012.',
    'Trưởng ban ISO/IEC 27001:2022',
    'Over 14 years of experience, let us go and express it',
    'Kiểm soát nội bộ, internal audit, 内部控制',
    'Phụ trách thiết kế và phát triển tính năng.',
  ])('nothing: %s', (text) => expect(checkCv(withBio(text), [])).toEqual([]));

  it('leaves plain skills and certifications alone', () => {
    const cv: CvContent = {
      ...EMPTY,
      skills: [{ id: 's', name: 'Vue 3, MongoDB', level: 4, translations: null }],
      certifications: [{ id: 'c', name: 'AWS SAA', issuer: 'AWS', issuedOn: null, translations: null }],
    };
    expect(checkCv(cv, [])).toEqual([]);
  });

  it('names a finding by its text, so confirming one never covers another wording', () => {
    const [a] = checkCv(withBio('Dùng Redis'), []);
    const [b] = checkCv(withBio('Dùng Redis ở đây'), []);
    expect(a?.id).not.toBe(b?.id);
  });
});

it.each(['\u200b', '\ufe0f', '\u034f', '\u3164', '\u2800'])('sees through a character that shows as nothing (%j)', (hidden) => {
  const split = (text: string): string => `${text.slice(0, 2)}${hidden}${text.slice(2)}`;
  expect(rulesOf(split('10.1.2.3'))).toContain('address');
  expect(rulesOf(split('0123456789abcdef0123456789abcdef'))).toContain('secret');
  expect(rulesOf(split('saobang'), ['saobang'])).toContain('banned');
  expect(rulesOf(split('Redis'))).toContain('technology');
});

describe('a CV made to slow the check down', () => {
  const longCv = (part: string, texts: number): CvContent => ({
    ...EMPTY,
    positions: Array.from({ length: texts }, (_, n) => ({
      id: String(n),
      usesCvText: false,
      company: 'A',
      startDate: '2020-01-01',
      endDate: null,
      title: 'B',
      description: part.repeat(Math.floor(4990 / part.length)),
      translations: null,
    })),
  });

  it('is checked quickly at the largest size allowed, whatever it repeats', () => {
    const banned = Array.from({ length: 200 }, (_, n) => `a${n} cấm`);
    for (const part of [':', 'a', '1', '1.', 'a-', 'a.', '1,', 'aB', 'ISO ', ' ', '一', '百', 'eyJ', 'a:', 'a://a:', '2000', 'năm ', 'AKIA']) {
      const cv = longCv(part, 20);
      const start = performance.now();
      expect(checkCv(cv, banned).some((f) => f.rule === 'size'), part).toBe(false);
      expect(performance.now() - start, part).toBeLessThan(1500);
    }
  });

  it('is blocked as a whole above that size, never checked in part', () => {
    expect(checkCv(longCv('a', Math.ceil(CV_TEXT_MAX / 4990) + 1), [])).toEqual([
      { id: 'size', level: 'block', rule: 'size', item: null, field: null, locale: 'vi', matches: [] },
    ]);
  });
});
