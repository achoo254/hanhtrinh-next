import { describe, expect, it } from 'vitest';
import { slugBase, slugCandidates } from './profile-slug';
import { slug, SLUG_MAX } from './schemas';

describe('slugBase', () => {
  it.each([
    ['Trần Thị Đào', 'tran-thi-dao'],
    ['Nguyễn Văn Ơn Ư', 'nguyen-van-on-u'],
    ['  Lan  Anh!! ', 'lan-anh'],
    ['A', 'nguoi-dung'],
    ['', 'nguoi-dung'],
    [null, 'nguoi-dung'],
    ['李小龙', 'nguoi-dung'],
  ])('%s → %s', (name, expected) => {
    expect(slugBase(name)).toBe(expected);
  });

  it('stays short enough for a suffix', () => {
    expect(slugBase('a'.repeat(80)).length).toBeLessThanOrEqual(SLUG_MAX - 9);
  });
});

describe('slugCandidates', () => {
  it('tries the plain base first, then suffixed forms, all valid slugs', () => {
    const candidates = slugCandidates('Lan Anh');
    expect(candidates[0]).toBe('lan-anh');
    for (const candidate of candidates) expect(slug.safeParse(candidate).success, candidate).toBe(true);
  });

  it('never offers a reserved or fallback base without a suffix', () => {
    expect(slugCandidates('Admin')[0]).toMatch(/^admin-[a-z0-9]{4}$/);
    expect(slugCandidates(null)[0]).toMatch(/^nguoi-dung-[a-z0-9]{4}$/);
  });
});
