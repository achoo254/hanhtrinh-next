import { describe, expect, it } from 'vitest';
import { DESCRIPTION_MAX, positionPrompt, STYLE, yearPrompt } from './art-prompts';

const sceneOf = (prompt: string): string => prompt.slice(STYLE.length);

describe('positionPrompt', () => {
  it('sets the scene from the industry and what the work was, in the same high-tech look', () => {
    const prompt = positionPrompt({ title: 'Quản lý kho', industry: 'Dược phẩm', description: 'Quản lý kho dược và lịch giao vắc xin cho trung tâm tiêm chủng.', company: 'Công ty A' });
    expect(prompt.startsWith(STYLE)).toBe(true);
    expect(prompt).toContain('Quản lý kho in Dược phẩm');
    expect(prompt).toContain('doing this work: Quản lý kho dược và lịch giao vắc xin cho trung tâm tiêm chủng');
    expect(prompt).toContain('a typical workplace of the Dược phẩm industry');
    expect(prompt).toContain('reimagined with the same high-tech look: holographic overlays, glowing data lines');
  });

  it('keeps the old scene without an industry or a description', () => {
    const expected = `${STYLE} Scene: the person at work as Kỹ sư, absorbed in their craft, in a sleek modern tech workspace that fits the role.`;
    expect(positionPrompt({ title: 'Kỹ sư' })).toBe(expected);
    expect(positionPrompt({ title: 'Kỹ sư', industry: '  ', description: null, company: 'Công ty A' })).toBe(expected);
    // A description made only of things that are removed counts as none.
    expect(positionPrompt({ title: 'Kỹ sư', description: '0912 345 678, a@b.vn', company: 'Công ty A' })).toBe(expected);
  });

  it('works with only one of them', () => {
    expect(positionPrompt({ title: 'Chuyên viên', industry: 'An ninh mạng' })).toContain('in An ninh mạng, absorbed in their craft. Setting: a typical workplace of the An ninh mạng industry');
    expect(positionPrompt({ title: 'Chuyên viên', description: 'Đánh giá tuân thủ ISO' })).toContain(
      'doing this work: Đánh giá tuân thủ ISO. Setting: the typical place where this work happens',
    );
  });

  it('drops numbers, URLs, emails and the company name from what the person typed', () => {
    const prompt = positionPrompt({
      title: 'Trưởng nhóm',
      industry: 'Bán lẻ thực phẩm FoodCo',
      description: 'Điều phối kho thực phẩm của FoodCo, doanh thu 1.200.000.000 VND, liên hệ +84 912 345 678, ops@foodco.vn, https://foodco.vn/kho.',
      company: 'FoodCo',
    });
    const scene = sceneOf(prompt);
    expect(scene).not.toMatch(/\d/);
    expect(scene).not.toContain('@');
    expect(scene).not.toContain('http');
    expect(scene).not.toContain('foodco.vn');
    expect(scene.toLowerCase()).not.toContain('foodco');
    expect(scene).toContain('Điều phối kho thực phẩm');
    expect(scene).toContain('Bán lẻ thực phẩm industry');
  });

  it('removes the company name only as a whole word', () => {
    const prompt = positionPrompt({ title: 'Kỹ sư', description: 'Anh dẫn đội bảo vệ mạng cho An', company: 'An' });
    expect(sceneOf(prompt)).toContain('doing this work: Anh dẫn đội bảo vệ mạng cho.');
  });

  it('cuts a long industry and description', () => {
    const prompt = positionPrompt({ title: 'Kỹ sư', industry: 'x'.repeat(120), description: 'y'.repeat(500) });
    expect(prompt).toContain(`in ${'x'.repeat(60)},`);
    expect(prompt).not.toContain('x'.repeat(61));
    expect(prompt).toContain('y'.repeat(DESCRIPTION_MAX));
    expect(prompt).not.toContain('y'.repeat(DESCRIPTION_MAX + 1));
  });
});

describe('yearPrompt', () => {
  it('names the industries of the roles of the year and sets the scene from them', () => {
    const prompt = yearPrompt(2024, [
      { title: 'Kỹ sư', industry: 'Dược phẩm', company: 'Công ty A' },
      { title: 'Trưởng nhóm', industry: null, company: 'Công ty B' },
    ]);
    expect(prompt).toContain('the year 2024 of their career working as Kỹ sư in Dược phẩm, then Trưởng nhóm,');
    expect(prompt).toContain('Setting: drawn from the workplaces of those industries');
    expect(prompt).not.toContain('Công ty');
  });

  it('stays as before without industries', () => {
    expect(yearPrompt(2023, [{ title: 'Kỹ sư' }])).toBe(
      `${STYLE} Scene: a moment that sums up the year 2023 of their career working as Kỹ sư, looking ahead with quiet confidence.`,
    );
    expect(yearPrompt(2023, [])).toBe(`${STYLE} Scene: a moment that sums up the year 2023 of their career, looking ahead with quiet confidence.`);
  });
});
