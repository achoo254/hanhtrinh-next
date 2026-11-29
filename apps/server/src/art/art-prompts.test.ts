import { describe, expect, it } from 'vitest';
import { DESCRIPTION_MAX, positionPrompt, scenePrompt, STYLE, yearPrompt } from './art-prompts';

const sceneOf = (prompt: string): string => prompt.slice(STYLE.length);

describe('positionPrompt', () => {
  it('sets the scene from the industry and what the work was, in the same high-tech look', () => {
    const prompt = positionPrompt({ title: 'Quản lý kho', industry: 'Dược phẩm', description: 'Quản lý kho dược và lịch giao vắc xin cho trung tâm tiêm chủng.', company: 'Công ty A' });
    expect(prompt.startsWith(STYLE)).toBe(true);
    expect(prompt).toContain('The person, working as Quản lý kho, is inside that workplace doing the work');
    expect(prompt).toContain('where this work happens: Quản lý kho dược và lịch giao vắc xin cho trung tâm tiêm chủng');
    expect(prompt).toContain('The workplace is the main subject and fills the frame: a typical workplace of the Dược phẩm field');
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
    expect(positionPrompt({ title: 'Chuyên viên', industry: 'An ninh mạng' })).toContain('fills the frame: a typical workplace of the An ninh mạng field, reimagined');
    expect(positionPrompt({ title: 'Chuyên viên', description: 'Đánh giá tuân thủ ISO' })).toContain(
      'fills the frame: the typical place of this work where this work happens: Đánh giá tuân thủ ISO, reimagined',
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
    expect(scene).toContain('Bán lẻ thực phẩm field');
  });

  it('removes the company name only as a whole word', () => {
    const prompt = positionPrompt({ title: 'Kỹ sư', description: 'Anh dẫn đội bảo vệ mạng cho An', company: 'An' });
    expect(sceneOf(prompt)).toContain('where this work happens: Anh dẫn đội bảo vệ mạng cho,');
  });

  it('cuts a long industry and description', () => {
    const prompt = positionPrompt({ title: 'Kỹ sư', industry: 'x'.repeat(120), description: 'y'.repeat(500) });
    expect(prompt).toContain(`of the ${'x'.repeat(60)} field`);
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

describe('scenePrompt', () => {
  it('leads with the scene the AI wrote, keeps the style and the role, drops companies and numbers', () => {
    const prompt = scenePrompt({ scene: 'a vaccination centre of VNVC hallway with 3 vaccine fridges; they walk with a tablet', title: 'Trưởng bộ phận', company: 'VNVC' });
    expect(prompt.startsWith(STYLE)).toBe(true);
    expect(prompt).toContain('The workplace is the main subject and fills the frame. Scene: a vaccination centre of hallway with vaccine fridges; they walk with a tablet.');
    expect(prompt).toContain('working as Trưởng bộ phận');
    expect(prompt).not.toContain('VNVC');
    expect(prompt.slice(STYLE.length)).not.toMatch(/\d/);
  });

  it('frames a year and removes every company of that year', () => {
    const prompt = scenePrompt({ scene: 'moving from FoodCo to MedCo, a bright logistics hub at dawn', year: 2021, companies: ['FoodCo', null, 'MedCo'] });
    expect(prompt).toContain('A moment of the year 2021 of their career.');
    expect(prompt).not.toContain('FoodCo');
    expect(prompt).not.toContain('MedCo');
  });
});
