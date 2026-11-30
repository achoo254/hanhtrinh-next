/**
 * Journal entries are plain text, often written by an AI over MCP with light Markdown: `#` headings, `-` lists and
 * blank lines. `parseJournalText` splits it into blocks to draw on /journal; `journalPreview` makes the short version
 * of the timeline. Nothing else of Markdown is read, and no text is dropped from the blocks.
 */
import { mentionsMoney, truncateOutsideAmounts } from '../money-text';

export type JournalBlock =
  | { readonly kind: 'heading'; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly string[] };

const HEADING = /^#{1,6}\s+(.+)$/;
const LIST_ITEM = /^[-*•]\s+(.+)$/;

/** Lines of one paragraph keep their line breaks; a blank line, a heading or a list ends it. */
export function parseJournalText(content: string): JournalBlock[] {
  const blocks: JournalBlock[] = [];
  let paragraph: string[] = [];
  let items: string[] = [];
  const flush = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join('\n') });
    if (items.length > 0) blocks.push({ kind: 'list', items });
    paragraph = [];
    items = [];
  };
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = HEADING.exec(line)?.[1];
    const item = LIST_ITEM.exec(line)?.[1];
    if (line === '') {
      flush();
    } else if (heading !== undefined) {
      flush();
      blocks.push({ kind: 'heading', text: heading });
    } else if (item !== undefined) {
      if (paragraph.length > 0) flush();
      items.push(item);
    } else {
      if (items.length > 0) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

/** Characters of the excerpt kept in the page; CSS cuts it to two lines. */
const EXCERPT_MAX = 240;
/** A first sentence shorter than this is more likely an abbreviation ("TS. Lan") than a title. */
const TITLE_MIN = 12;
const FIRST_SENTENCE = new RegExp(`^(.{${TITLE_MIN},}?)(?:[.!?](?=\\s)|[。！？])\\s*(.+)$`);

export interface JournalPreview {
  readonly title: string;
  /** What follows the title, on one line; empty when the title says it all. */
  readonly excerpt: string;
}

/** The first sentence (or first line) as the title and the start of the rest, without the Markdown marks. */
export function journalPreview(content: string): JournalPreview {
  const lines = parseJournalText(content)
    .flatMap((block) => (block.kind === 'list' ? block.items : block.text.split('\n')))
    .filter((line) => line !== '');
  const first = lines[0] ?? '';
  const sentence = FIRST_SENTENCE.exec(first);
  const title = sentence?.[1] ?? first;
  const rest = [sentence?.[2] ?? '', ...lines.slice(1)].filter((line) => line !== '').join(' ');
  return {
    title: title.replace(/[.:：。]$/, ''),
    excerpt: truncateOutsideAmounts(rest, EXCERPT_MAX, mentionsMoney(content)),
  };
}

const LONG_CHARACTERS = 800;
const LONG_LINES = 12;

/** Long enough to start folded on /journal. */
export function isLongJournalText(content: string): boolean {
  return content.length > LONG_CHARACTERS || content.split('\n').length > LONG_LINES;
}

/** The id of an entry's element on /journal, and the fragment the timeline links to. */
export const journalAnchor = (id: string): string => `journal-${id}`;
