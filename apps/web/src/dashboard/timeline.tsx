/**
 * The journey under the dashboard: a vertical line of years, each job a card with its picture, role, company,
 * period and achievements, then the skills begun and a few journal lines of that year. Future years with an income
 * target come last, faded. Pictures are drawn placeholders until the AI-painted ones arrive.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Position } from '../career/career-types';
import { formatDate } from '../career/format-date';
import { Money } from '../career/money-visibility';
import { useI18n } from '../i18n';
import { PositionPeriod } from '../pages/positions-page';
import type { TimelineYear } from './timeline-model';

const VARIANTS = 3;

/** A small landscape in the theme's colours: hills, a road and a sun, in one of three arrangements. */
export function TimelineVisual({ seed }: { readonly seed: number }): ReactNode {
  const variant = ((seed % VARIANTS) + VARIANTS) % VARIANTS;
  return (
    <svg className={`tl-visual tl-visual-${variant}`} viewBox="0 0 160 100" aria-hidden="true" focusable="false" data-id="timeline-visual">
      <rect className="tl-sky" width="160" height="100" />
      <circle className="tl-sun" cx={variant === 1 ? 40 : 122} cy={variant === 2 ? 22 : 30} r="13" />
      <path className="tl-hill-far" d={variant === 0 ? 'M0,70 Q40,38 80,62 T160,52 V100 H0Z' : 'M0,62 Q50,30 100,58 T160,60 V100 H0Z'} />
      <path className="tl-hill-near" d={variant === 2 ? 'M0,82 Q60,58 110,78 T160,74 V100 H0Z' : 'M0,78 Q70,64 120,84 T160,80 V100 H0Z'} />
      <path className="tl-road" d={variant === 1 ? 'M70,100 C78,86 96,80 108,66' : 'M90,100 C84,88 66,82 58,70'} />
    </svg>
  );
}

function PositionCard({ position }: { readonly position: Position }): ReactNode {
  const { t, locale } = useI18n();
  const seed = [...position.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return (
    <article className="shell-card tl-card" data-id="timeline-position">
      <TimelineVisual seed={seed} />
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

function YearBlock({ entry }: { readonly entry: TimelineYear }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <li className={entry.future ? 'tl-year tl-future' : 'tl-year'} data-id={`timeline-year-${entry.year}`}>
      <h3 className="tl-year-label">
        {entry.year}
        {entry.future ? <span className="badge badge-muted">{t('timeline.future')}</span> : null}
      </h3>
      <div className="tl-year-body">
        {entry.positions.map((position) => (
          <PositionCard key={position.id} position={position} />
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

export function Timeline({ years }: { readonly years: readonly TimelineYear[] }): ReactNode {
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
            <YearBlock key={entry.year} entry={entry} />
          ))}
        </ol>
      )}
    </section>
  );
}
