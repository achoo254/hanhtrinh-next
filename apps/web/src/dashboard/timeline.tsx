/**
 * The journey under the dashboard: a vertical line of years, each job a card with its picture, role, company,
 * period and achievements, then the skills begun and a few journal lines of that year. Future years with an income
 * target come last, faded. A job or a past year shows its AI-painted picture once drawn (art/art-slot.tsx), the
 * default landscape until then; a year's recap clip plays under its picture.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArtAction, ArtClip, ArtPicture, subjectArt, type ArtState } from '../art/art-slot';
import type { Position } from '../career/career-types';
import { formatDate } from '../career/format-date';
import { Money } from '../career/money-visibility';
import { useI18n } from '../i18n';
import { PositionPeriod } from '../pages/positions-page';
import type { TimelineYear } from './timeline-model';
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
 * The recap of a past year, last in the year: one picture of the year as a whole (drawn from that year's jobs) and its
 * recap clip once that picture is drawn. Titled and explained, so it does not read as a stray job card.
 */
function YearArt({ year, art }: { readonly year: number; readonly art: ArtState }): ReactNode {
  const { t } = useI18n();
  const picture = subjectArt(art, 'image', { year });
  const clip = subjectArt(art, 'clip', { year });
  return (
    <div className="shell-card tl-card tl-year-art" data-id="timeline-year-art">
      <div className="tl-media">
        <ArtPicture entry={picture} seed={year} subject={String(year)} />
        <ArtAction art={art} request={{ kind: 'image', year }} label={t('art.drawYear', { year })} entry={picture} />
      </div>
      <div className="tl-card-body">
        <h4 className="record-title">{t('timeline.yearArt.title', { year })}</h4>
        <p className="record-meta muted" data-id="timeline-year-art-hint">
          {t(art.engine === 'pc' ? 'timeline.yearArt.hintClip' : 'timeline.yearArt.hint')}
        </p>
        <ArtClip entry={clip} year={year} />
        {picture.done && art.engine === 'pc' ? <ArtAction art={art} request={{ kind: 'clip', year }} label={t('art.makeClip', { year })} entry={clip} /> : null}
      </div>
    </div>
  );
}

function YearBlock({ entry, art }: { readonly entry: TimelineYear; readonly art: ArtState | null }): ReactNode {
  const { t, locale } = useI18n();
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
        {entry.skills.length > 0 ? (
          <p className="tl-line" data-id="timeline-skills">
            <span className="record-label">{t('timeline.newSkills')}:</span> {entry.skills.map((s) => s.name).join(', ')}
          </p>
        ) : null}
        {entry.journal.length > 0 ? (
          <ul className="tl-journal" aria-label={t('timeline.journal')} data-id="timeline-journal">
            {entry.journal.map((j) => (
              <li key={j.id}>
                <span className="muted">{formatDate(j.happenedOn, locale)}</span> {j.content}
              </li>
            ))}
          </ul>
        ) : null}
        {art && !entry.future ? <YearArt year={entry.year} art={art} /> : null}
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
