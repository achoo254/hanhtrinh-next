import { describe, expect, it } from 'vitest';
import { isLongJournalText, journalPreview, parseJournalText } from './journal-text';

describe('parseJournalText', () => {
  it('splits headings, paragraphs and lists, keeping line breaks inside a paragraph', () => {
    expect(parseJournalText('Intro:\nsecond line\n\n\n## Job A\nWhat I did\n- one\n- two\nAfter\r\n### Job B')).toEqual([
      { kind: 'paragraph', text: 'Intro:\nsecond line' },
      { kind: 'heading', text: 'Job A' },
      { kind: 'paragraph', text: 'What I did' },
      { kind: 'list', items: ['one', 'two'] },
      { kind: 'paragraph', text: 'After' },
      { kind: 'heading', text: 'Job B' },
    ]);
  });

  it('leaves text that only looks like a mark alone', () => {
    expect(parseJournalText('#hashtag\n-5% this month')).toEqual([{ kind: 'paragraph', text: '#hashtag\n-5% this month' }]);
  });
});

describe('journalPreview', () => {
  it('takes the first sentence as the title and the rest as the excerpt', () => {
    expect(journalPreview('Sếp khen bản thiết kế. Cả nhóm dùng lại.\n- Bài học')).toEqual({ title: 'Sếp khen bản thiết kế', excerpt: 'Cả nhóm dùng lại. Bài học' });
    expect(journalPreview('项目按时上线，大家都很高兴。之后继续改进')).toEqual({ title: '项目按时上线，大家都很高兴', excerpt: '之后继续改进' });
  });

  it('does not cut at an abbreviation, a number or a file name', () => {
    expect(journalPreview('TS. Lan khen bản v2.0 của api.md').title).toBe('TS. Lan khen bản v2.0 của api.md');
  });

  it('uses the first line, without Markdown marks, and has no excerpt when nothing follows', () => {
    expect(journalPreview('\n## Shipped it:\n\n- Fast')).toEqual({ title: 'Shipped it', excerpt: 'Fast' });
    expect(journalPreview('Shipped v2')).toEqual({ title: 'Shipped v2', excerpt: '' });
  });

  it('keeps the excerpt of a very long entry short', () => {
    expect(journalPreview(`Archive\n${'word '.repeat(900)}`).excerpt.length).toBeLessThanOrEqual(241);
  });
});

it('isLongJournalText looks at both the characters and the lines', () => {
  expect(isLongJournalText('Shipped v2')).toBe(false);
  expect(isLongJournalText('x'.repeat(801))).toBe(true);
  expect(isLongJournalText('- a\n'.repeat(13))).toBe(true);
});
