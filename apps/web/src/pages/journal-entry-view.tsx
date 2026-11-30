/**
 * One journal entry on /journal: its date, its text drawn with headings and lists (amounts hidden until revealed), its tags, and a note when it stays
 * off the timeline. A long entry starts folded; the one the address points at (`#journal-<id>`, from the timeline)
 * starts open, scrolled to and focused.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { JournalEntry } from '../career/career-types';
import { formatDate } from '../career/format-date';
import { isLongJournalText, journalAnchor, parseJournalText, type JournalBlock } from '../career/journal-text';
import { TextWithAmounts } from '../career/money-visibility';
import { useI18n } from '../i18n';

function Block({ block, content }: { readonly block: JournalBlock; readonly content: string }): ReactNode {
  const draw = (text: string): ReactNode => <TextWithAmounts text={text} context={content} />;
  switch (block.kind) {
    case 'heading':
      return <h2 className="journal-heading">{draw(block.text)}</h2>;
    case 'list':
      return (
        <ul className="journal-points">
          {block.items.map((item, i) => (
            <li key={i}>{draw(item)}</li>
          ))}
        </ul>
      );
    case 'paragraph':
      return <p className="journal-paragraph">{draw(block.text)}</p>;
  }
}

export function JournalEntryView({ entry }: { readonly entry: JournalEntry }): ReactNode {
  const { t, locale } = useI18n();
  const { hash } = useLocation();
  const anchor = journalAnchor(entry.id);
  const target = hash === `#${anchor}`;
  const { content } = entry;
  const long = content !== null && isLongJournalText(content);
  const [open, setOpen] = useState(target);
  const textId = useId();
  const element = useRef<HTMLDivElement>(null);
  // The list is drawn after its data loads, so the browser's own jump to the fragment finds nothing: do it here.
  useEffect(() => {
    if (!target || !element.current) return;
    element.current.focus({ preventScroll: true });
    if (typeof element.current.scrollIntoView === 'function') element.current.scrollIntoView();
  }, [target]);
  const date = formatDate(entry.happenedOn, locale);
  return (
    <div className="journal-entry" id={anchor} ref={element} tabIndex={-1} data-id="journal-entry">
      <p className="record-meta">
        <time dateTime={entry.happenedOn}>{date}</time>
        {entry.showOnTimeline ? null : (
          <span className="badge badge-muted" data-id="journal-off-timeline">
            {t('journal.offTimeline')}
          </span>
        )}
      </p>
      <div className={long && !open ? 'journal-text journal-text-folded' : 'journal-text'} id={textId} data-id="journal-text">
        {content === null ? (
          <p className="notice notice-warning" data-id="journal-unreadable">
            {t('journal.unreadable')}
          </p>
        ) : (
          parseJournalText(content).map((block, i) => <Block key={i} block={block} content={content} />)
        )}
      </div>
      {long ? (
        <button
          type="button"
          className="shell-btn btn-secondary btn-small journal-toggle"
          aria-expanded={open}
          aria-controls={textId}
          aria-label={`${t(open ? 'journal.less' : 'journal.more')}: ${date}`}
          onClick={() => setOpen(!open)}
          data-id="journal-toggle"
        >
          {t(open ? 'journal.less' : 'journal.more')}
        </button>
      ) : null}
      {entry.tags.length > 0 ? (
        <ul className="tags" aria-label={t('journal.tags')}>
          {entry.tags.map((tag) => (
            <li key={tag} className="badge badge-muted">
              {tag}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
