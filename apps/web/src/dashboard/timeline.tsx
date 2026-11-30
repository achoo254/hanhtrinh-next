/**
 * The journey under the dashboard: a vertical line of years, each job a card with its picture, role, company,
 * period and achievements, then the skills begun and a few journal moments of that year, each a title
 * and at most two lines that open the full entry on /journal. Future years with an income
 * target come last, faded. A job or a past year shows its AI-painted picture once drawn (art/art-slot.tsx), the
 * default landscape until then; a year's recap clip plays under its picture.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArtAction, ArtClip, ArtPicture, subjectArt, type ArtState } from '../art/art-slot';
import type { Position } from '../career/career-types';
import { formatDate } from '../career/format-date';
import { journalAnchor, journalPreview } from '../career/journal-text';
import { Money, TextWithAmounts } from '../career/money-visibility';
import { useI18n } from '../i18n';
import { PositionPeriod } from '../pages/positions-page';
import type { JournalMoment as Moment, TimelineYear } from './timeline-model';
import { TimelineVisual } from './timeline-visual';

function PositionCard({ position, art }: { readonly position: Position; readonly art: ArtState | null }): ReactNode {
  const { t, locale } = useI18n();
  const seed = [...position.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const entry = subjectArt(art, 'image', { positionId: position.id });
  return (
    <article className="shell-card tl-card" data-id="timeline-position">
      <div className="tl-media">
        <ArtPicture entry={entry} seed={seed} subject={position.title} />
        {art ? <ArtAction art={art} request={{ kind: 'image', positionId: position.id }} label={t('art.draw')} entry={entry} /> : null}
      </div>
      <div className="tl-card-body">
        <h4 className="record-title">
          {position.title} <span className="record-sub">· {position.company}</span>
        </h4>
        <p className="record-meta">
          <PositionPeriod position={position} />
          {position.endDate === null ? <span className="badge">{t('timeline.current')}</span> : null}
          {position.estimated ? <span className="badge badge-muted">{t('common.estimated')}</span> : null}
        </p>
        {position.achievements.length > 0 ? (
          <ul className="tl-achievements" aria-label={t('timeline.achievements')}>
            {position.achievements.map((a) => (
              <li key={a.id}>
                <b>{a.title}</b>
                {a.achievedOn ? <span className="muted"> · {formatDate(a.achievedOn, locale)}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </article>
  );
}

/**
 * The recap of a past year, last in the year and set apart from the job cards (tinted, gradient edge, larger media):
 * the year's own picture, replaced by its recap clip once one is made, the year in numbers, and the actions for both.
 */
function YearRecap({ entry, art }: { readonly entry: TimelineYear; readonly art: ArtState }): ReactNode {
  const { t } = useI18n();
  const { year } = entry;
  const picture = subjectArt(art, 'image', { year });
  const clip = subjectArt(art, 'clip', { year });
  const stats = ([
    { key: 'timeline.yearArt.jobs', count: entry.positions.length + entry.continuing.length },
    { key: 'timeline.yearArt.achievements', count: entry.positions.reduce((sum, p) => sum + p.achievements.length, 0) },
    { key: 'timeline.yearArt.skills', count: entry.skills.length },
  ] as const).filter((s) => s.count > 0);
  return (
    <section className="tl-recap" data-id="timeline-year-art" aria-label={t('timeline.yearArt.title', { year })}>
      <div className="tl-recap-media">
        {clip.done ? <ArtClip entry={clip} year={year} /> : <ArtPicture entry={picture} seed={year} subject={String(year)} />}
      </div>
      <div className="tl-recap-body">
        <p className="tl-recap-eyebrow">{t('timeline.yearArt.eyebrow')}</p>
        <h4 className="tl-recap-title">{t('timeline.yearArt.title', { year })}</h4>
        {stats.length > 0 ? (
          <dl className="tl-recap-stats" data-id="timeline-year-stats">
            {stats.map((s) => (
              <div key={s.key} className="tl-recap-stat">
                <dt>{t(s.key)}</dt>
                <dd>{s.count}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <p className="tl-recap-hint muted" data-id="timeline-year-art-hint">
          {t(art.engine === 'pc' ? 'timeline.yearArt.hintClip' : 'timeline.yearArt.hint')}
        </p>
        <div className="tl-recap-actions">
          <ArtAction art={art} request={{ kind: 'image', year }} label={t('art.drawYear', { year })} redrawLabel={t('art.redrawPicture')} entry={picture} />
          {art.engine !== 'pc' ? null : picture.done ? (
            <ArtAction art={art} request={{ kind: 'clip', year }} label={t('art.makeClip', { year })} redrawLabel={t('art.redoClip')} entry={clip} />
          ) : (
            // Shown before the year's picture exists, so the clip is discoverable; it is made from that picture.
            <div className="art-action" data-id="timeline-clip-locked">
              <button type="button" className="shell-btn btn-secondary btn-small" disabled aria-describedby={`clip-locked-${year}`}>
                {t('art.makeClip', { year })}
              </button>
              <p className="art-status muted" id={`clip-locked-${year}`}>
                {t('art.clipNeedsImage')}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function JournalMoment({ entry }: { readonly entry: Moment }): ReactNode {
  const { locale } = useI18n();
  const { title, excerpt } = journalPreview(entry.content);
  return (
    <li className="tl-moment" data-id="timeline-moment">
      <time className="tl-moment-date muted" dateTime={entry.happenedOn}>
        {formatDate(entry.happenedOn, locale)}
      </time>
      <div className="tl-moment-body">
        <Link className="tl-moment-title" to={`/journal#${journalAnchor(entry.id)}`}>
          <TextWithAmounts text={title} context={entry.content} />
        </Link>
        {excerpt === '' ? null : (
          <p className="tl-moment-excerpt muted">
            <TextWithAmounts text={excerpt} context={entry.content} />
          </p>
        )}
      </div>
    </li>
  );
}

function YearBlock({ entry, art }: { readonly entry: TimelineYear; readonly art: ArtState | null }): ReactNode {
  const { t } = useI18n();
  return (
    <li className={entry.future ? 'tl-year tl-future' : 'tl-year'} data-id={`timeline-year-${entry.year}`}>
      <h3 className="tl-year-label">
        {entry.year}
        {entry.future ? <span className="badge badge-muted">{t('timeline.future')}</span> : null}
      </h3>
      <div className="tl-year-body">
        {entry.positions.map((position) => (
          <PositionCard key={position.id} position={position} art={entry.future ? null : art} />
        ))}
        {entry.continuing.length > 0 ? (
          <p className="tl-line" data-id="timeline-continuing">
            <span className="record-label">{t('timeline.continuing')}:</span>{' '}
            {entry.continuing.map((p) => `${p.title} · ${p.company}`).join(', ')}
          </p>
        ) : null}
        {entry.skills.length > 0 ? (
          <p className="tl-line" data-id="timeline-skills">
            <span className="record-label">{t('timeline.newSkills')}:</span> {entry.skills.map((s) => s.name).join(', ')}
          </p>
        ) : null}
        {entry.journal.length > 0 ? (
          <section className="shell-card tl-journal" aria-label={`${t('timeline.journal')} ${entry.year}`} data-id="timeline-journal">
            <h4 className="record-label tl-journal-title">{t('timeline.journal')}</h4>
            <ul className="tl-moments">
              {entry.journal.map((j) => (
                <JournalMoment key={j.id} entry={j} />
              ))}
            </ul>
            {entry.journalMore > 0 ? (
              <Link className="tl-journal-more" to="/journal" data-id="timeline-journal-more">
                {t('timeline.journalMore', { count: entry.journalMore })}
              </Link>
            ) : null}
          </section>
        ) : null}
        {art && !entry.future ? <YearRecap entry={entry} art={art} /> : null}
        {entry.future && (entry.targetNet !== null || entry.unreadable) ? (
          <div className="shell-card tl-card tl-target" data-id="timeline-target">
            <TimelineVisual seed={entry.year} />
            <div className="tl-card-body">
              <h4 className="record-title">{t('timeline.targetNet', { year: entry.year })}</h4>
              <p className="stat-value">
                <Money value={entry.targetNet} unreadable={entry.unreadable} />
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** `art` is null while the pictures could not be read: the timeline then shows the default pictures, without actions. */
export function Timeline({ years, art = null }: { readonly years: readonly TimelineYear[]; readonly art?: ArtState | null }): ReactNode {
  const { t } = useI18n();
  return (
    <section className="timeline" data-id="timeline" aria-labelledby="timeline-title">
      <h2 className="section-title" id="timeline-title">
        {t('timeline.title')}
      </h2>
      {years.length === 0 ? (
        <p className="records-empty" data-id="timeline-empty">
          {t('timeline.empty')} <Link to="/positions">{t('positions.add')}</Link>
        </p>
      ) : (
        <ol className="tl-years">
          {years.map((entry) => (
            <YearBlock key={entry.year} entry={entry} art={art} />
          ))}
        </ol>
      )}
    </section>
  );
}
