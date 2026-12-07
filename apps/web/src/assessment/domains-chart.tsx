/**
 * The levels of an assessment's domains: a strip of figures (average, strongest, weakest, moves since last time), a
 * radar (inline SVG) for three domains or more with the previous assessment as a dashed layer on the domains it shares
 * by name, and beside it the list of every domain with its level as five pips, its name on the scale and how it moved.
 * Hovering an axis or a row, or focusing a row, highlights that domain on the radar and shows a tooltip with its
 * judgement; a row links to the domain's full judgement further down. The drawing is one image for assistive
 * technology (role="img" with the levels in its label); the list carries the same facts as text.
 */
import { useState, type ReactNode } from 'react';
import { saigonDate } from '../art/art-error-message';
import { formatDate } from '../career/format-date';
import { useI18n, type MessageKey } from '../i18n';
import type { AssessmentHead, Domain } from './assessment-api';
import { domainAnchor } from './assessment-sections';
import {
  buildRadar,
  domainStats,
  LEVEL_MAX,
  levelChange,
  percentOf,
  previousLevels,
  RADAR_HEIGHT,
  RADAR_MIN_DOMAINS,
  RADAR_WIDTH,
  type LevelChange,
  type RadarModel,
} from './radar-model';

const LEVEL_NAME_KEYS: readonly MessageKey[] = ['skills.level.1', 'skills.level.2', 'skills.level.3', 'skills.level.4', 'skills.level.5'];
const PIPS = Array.from({ length: LEVEL_MAX }, (_, i) => i + 1);

function useLevelName(): (level: number) => string {
  const { t } = useI18n();
  return (level) => {
    const key = LEVEL_NAME_KEYS[level - 1];
    return t('assessment.levelName', { level, name: key ? t(key) : '' });
  };
}

function Change({ change }: { readonly change: LevelChange }): ReactNode {
  const { t } = useI18n();
  if (!change) return null;
  const text =
    change.kind === 'up'
      ? t('assessment.delta.up', { n: change.by })
      : change.kind === 'down'
        ? t('assessment.delta.down', { n: change.by })
        : t(change.kind === 'same' ? 'assessment.delta.same' : 'assessment.delta.new');
  const arrow = change.kind === 'up' ? '▲' : change.kind === 'down' ? '▼' : null;
  return (
    <span className={`level-change level-change-${change.kind}`} data-id="level-change">
      {arrow ? <span aria-hidden="true">{arrow}</span> : null}
      {text}
      {change.kind === 'new' ? null : <span className="shell-sr-only"> {t('assessment.delta.vsPrevious')}</span>}
    </span>
  );
}

function Pips({ level }: { readonly level: number }): ReactNode {
  return (
    <span className="level-pips" aria-hidden="true">
      {PIPS.map((n) => (
        <span key={n} className={n <= level ? 'level-pip level-pip-on' : 'level-pip'} />
      ))}
    </span>
  );
}

interface Row {
  readonly domain: Domain;
  readonly before: number | undefined;
  readonly change: LevelChange;
}

function Radar({ model, active, onActive }: { readonly model: RadarModel; readonly active: number | null; readonly onActive: (index: number | null) => void }): ReactNode {
  return (
    <svg className="radar" viewBox={`0 0 ${RADAR_WIDTH} ${RADAR_HEIGHT}`} focusable="false" aria-hidden="true" data-id="radar-svg">
      {model.rings.map((points, i) => (
        <polygon key={i} points={points} className={i === model.rings.length - 1 ? 'radar-ring radar-ring-outer' : 'radar-ring'} />
      ))}
      {model.axes.map((axis, i) => (
        <line key={`${i}-${axis.name}`} className={i === active ? 'radar-axis radar-axis-active' : 'radar-axis'} x1={RADAR_WIDTH / 2} y1={RADAR_HEIGHT / 2} x2={axis.end.x} y2={axis.end.y} />
      ))}
      {model.ringLabels.map((r) => (
        <text key={r.level} className="radar-ring-label" x={r.x} y={r.y} dominantBaseline="middle">
          {r.level}
        </text>
      ))}
      {model.previous ? (
        <g className="radar-layer radar-previous" data-id="radar-previous">
          <polygon points={model.previous.points} className="radar-area" />
          {model.previous.vertices.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={3} className="radar-point" />
          ))}
        </g>
      ) : null}
      <g className="radar-layer radar-current" data-id="radar-current">
        <polygon points={model.current.points} className="radar-area" />
        {model.current.vertices.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={i === active ? 7 : 4.5} className="radar-point" />
        ))}
      </g>
      {model.axes.map((axis, i) => {
        const vertex = model.current.vertices[i];
        const lineHeight = 17;
        const firstDy = axis.baseline === 'hanging' ? 0 : axis.baseline === 'middle' ? -((axis.lines.length - 1) * lineHeight) / 2 : -(axis.lines.length - 1) * lineHeight;
        return (
          <a key={`${i}-${axis.name}`} href={`#${domainAnchor(i)}`} tabIndex={-1} className={i === active ? 'radar-hit radar-hit-active' : 'radar-hit'} onMouseEnter={() => onActive(i)} onMouseLeave={() => onActive(null)}>
            {vertex ? <circle cx={vertex.x} cy={vertex.y} r={16} className="radar-hit-area" /> : null}
            <line x1={RADAR_WIDTH / 2} y1={RADAR_HEIGHT / 2} x2={axis.end.x} y2={axis.end.y} className="radar-hit-axis" />
            <text className="radar-label" x={axis.labelAt.x} y={axis.labelAt.y} textAnchor={axis.anchor} dominantBaseline={axis.baseline}>
              {axis.lines.map((line, n) => (
                <tspan key={n} x={axis.labelAt.x} dy={n === 0 ? firstDy : lineHeight}>
                  {line}
                </tspan>
              ))}
            </text>
            <text className="radar-index" x={axis.indexAt.x} y={axis.indexAt.y} textAnchor="middle" dominantBaseline="middle">
              {i + 1}
            </text>
          </a>
        );
      })}
    </svg>
  );
}

function Tooltip({ model, rows, index }: { readonly model: RadarModel; readonly rows: readonly Row[]; readonly index: number }): ReactNode {
  const { t } = useI18n();
  const levelName = useLevelName();
  const row = rows[index];
  const vertex = model.current.vertices[index];
  if (!row || !vertex) return null;
  const at = percentOf(vertex);
  // Beside the point, towards the middle of the drawing, so it never leaves the card.
  const side = at.left > 52 ? 'left' : 'right';
  return (
    <div className={`radar-tooltip radar-tooltip-${side}`} style={{ left: `${at.left}%`, top: `${at.top}%` }} aria-hidden="true" data-id="radar-tooltip">
      <strong className="radar-tooltip-name">{row.domain.name}</strong>
      <span className="radar-tooltip-level">
        {levelName(row.domain.level)} <Change change={row.change} />
      </span>
      {row.before === undefined ? null : <span className="radar-tooltip-sub">{t('assessment.tooltip.previous', { level: row.before })}</span>}
      <span className="radar-tooltip-text">{row.domain.judgement}</span>
      <span className="radar-tooltip-sub">
        {row.domain.evidence.length > 0 ? `${t('assessment.tooltip.evidence', { count: row.domain.evidence.length })} · ` : ''}
        {t('assessment.tooltip.more')}
      </span>
    </div>
  );
}

function LevelList({ rows, active, onActive }: { readonly rows: readonly Row[]; readonly active: number | null; readonly onActive: (index: number | null) => void }): ReactNode {
  const { t } = useI18n();
  const levelName = useLevelName();
  return (
    <ol className="domain-levels" aria-label={t('assessment.chart.list')} data-id="domain-levels">
      {rows.map((row, i) => (
        <li key={`${i}-${row.domain.name}`} data-id="domain-level">
          <a
            href={`#${domainAnchor(i)}`}
            className={i === active ? 'domain-level domain-level-active' : 'domain-level'}
            title={row.domain.judgement}
            onMouseEnter={() => onActive(i)}
            onMouseLeave={() => onActive(null)}
            onFocus={() => onActive(i)}
            onBlur={() => onActive(null)}
          >
            <span className="domain-level-index" aria-hidden="true">
              {i + 1}
            </span>
            <span className="domain-level-main">
              <span className="domain-level-name">{row.domain.name}</span>
              <Pips level={row.domain.level} />
            </span>
            <span className="domain-level-side">
              <span className="domain-level-value" data-id="domain-level-value">
                {levelName(row.domain.level)}
              </span>
              <Change change={row.change} />
            </span>
          </a>
        </li>
      ))}
    </ol>
  );
}

function Stats({ domains, rows, hasPrevious }: { readonly domains: readonly Domain[]; readonly rows: readonly Row[]; readonly hasPrevious: boolean }): ReactNode {
  const { t, locale } = useI18n();
  const stats = domainStats(domains);
  if (!stats) return null;
  const count = (kind: 'up' | 'down' | 'same'): number => rows.filter((r) => r.change?.kind === kind).length;
  const average = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(stats.average);
  return (
    <dl className="chart-stats" data-id="assessment-chart-stats">
      <div className="chart-stat">
        <dt>{t('assessment.stat.average')}</dt>
        <dd data-id="stat-average">
          <span className="chart-stat-big">{average}</span>/{LEVEL_MAX}
        </dd>
      </div>
      <div className="chart-stat">
        <dt>{t('assessment.stat.strongest')}</dt>
        <dd data-id="stat-strongest">
          {stats.strongest.name} · {stats.strongest.level}/{LEVEL_MAX}
        </dd>
      </div>
      {stats.weakest ? (
        <div className="chart-stat">
          <dt>{t('assessment.stat.weakest')}</dt>
          <dd data-id="stat-weakest">
            {stats.weakest.name} · {stats.weakest.level}/{LEVEL_MAX}
          </dd>
        </div>
      ) : null}
      {hasPrevious ? (
        <div className="chart-stat">
          <dt>{t('assessment.stat.change')}</dt>
          <dd data-id="stat-change">{t('assessment.stat.changeValue', { up: count('up'), down: count('down'), same: count('same') })}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/** The chart of `assessment`'s domains, overlaid with `previous` (the assessment before it) when they share domains. */
export function DomainsChart({ assessment, previous }: { readonly assessment: AssessmentHead; readonly previous: AssessmentHead | null }): ReactNode {
  const { t, locale } = useI18n();
  const [active, setActive] = useState<number | null>(null);
  const domains = assessment.domains;
  const before = previousLevels(domains, previous?.domains ?? null);
  const hasPrevious = before !== null;
  const rows: Row[] = domains.map((domain) => {
    const old = before?.get(domain.name);
    return { domain, before: old, change: levelChange(domain.level, old, hasPrevious) };
  });
  const model = domains.length >= RADAR_MIN_DOMAINS ? buildRadar(domains, before) : null;
  const levels = domains.map((d) => `${d.name} ${d.level}/${LEVEL_MAX}`).join(', ');
  const previousText = before ? [...before].map(([name, level]) => `${name} ${level}/${LEVEL_MAX}`).join(', ') : null;
  const label = previousText ? `${t('assessment.chart.aria', { levels })} ${t('assessment.chart.ariaPrevious', { levels: previousText })}` : t('assessment.chart.aria', { levels });
  const titleId = 'assessment-chart-title';
  return (
    <figure className="shell-card chart-card assessment-chart" data-id="assessment-chart" aria-labelledby={titleId}>
      <figcaption className="assessment-chart-head">
        <h2 className="card-title" id={titleId}>
          {t('assessment.chart.title')}
        </h2>
        <p className="record-sub">{t('assessment.chart.lede')}</p>
      </figcaption>
      <Stats domains={domains} rows={rows} hasPrevious={hasPrevious} />
      <div className={model ? 'assessment-chart-body' : 'assessment-chart-body assessment-chart-body-list'}>
        {model ? (
          <div className="radar-wrap">
            <div className="radar-image" role="img" aria-label={label} data-id="assessment-chart-image">
              <Radar model={model} active={active} onActive={setActive} />
            </div>
            {active === null ? null : <Tooltip model={model} rows={rows} index={active} />}
            <ul className="chart-legend" data-id="assessment-chart-legend">
              <li>
                <span className="legend-swatch legend-assessment-current" aria-hidden="true" />
                {t('assessment.legend.current')}
              </li>
              {before && previous ? (
                <li data-id="assessment-legend-previous">
                  <span className="legend-swatch legend-assessment-previous" aria-hidden="true" />
                  {t('assessment.legend.previous', { date: formatDate(saigonDate(previous.createdAt), locale) })}
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}
        <LevelList rows={rows} active={active} onActive={setActive} />
      </div>
    </figure>
  );
}
