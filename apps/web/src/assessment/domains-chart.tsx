/**
 * The levels of an assessment's domains as a chart: a radar (inline SVG) for three domains or more, bars for one or
 * two, with the previous assessment's levels as a second, dashed layer on the domains it shares by name. The drawing
 * is one image for assistive technology (role="img" with the levels in its label); a visually hidden table under it
 * lists every domain with its level now and before.
 */
import type { ReactNode } from 'react';
import { saigonDate } from '../art/art-error-message';
import { formatDate } from '../career/format-date';
import { useI18n } from '../i18n';
import type { AssessmentHead } from './assessment-api';
import { buildRadar, LEVEL_MAX, levelPercent, previousLevels, RADAR_HEIGHT, RADAR_MIN_DOMAINS, RADAR_WIDTH, type DomainLevel } from './radar-model';

function Radar({ domains, previous }: { readonly domains: readonly DomainLevel[]; readonly previous: ReadonlyMap<string, number> | null }): ReactNode {
  const model = buildRadar(domains, previous);
  return (
    <svg className="radar" viewBox={`0 0 ${RADAR_WIDTH} ${RADAR_HEIGHT}`} focusable="false" aria-hidden="true" data-id="radar-svg">
      {model.rings.map((points, i) => (
        <polygon key={i} points={points} className="radar-ring" />
      ))}
      {model.axes.map((axis, i) => (
        <g key={`${i}-${axis.name}`}>
          <line className="radar-axis" x1={RADAR_WIDTH / 2} y1={RADAR_HEIGHT / 2} x2={axis.end.x} y2={axis.end.y} />
          <text className="radar-label" x={axis.labelAt.x} y={axis.labelAt.y} textAnchor={axis.anchor} dominantBaseline={axis.baseline}>
            {axis.label}
          </text>
        </g>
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
          <circle key={i} cx={p.x} cy={p.y} r={4} className="radar-point" />
        ))}
      </g>
    </svg>
  );
}

function Bars({ domains, previous }: { readonly domains: readonly DomainLevel[]; readonly previous: ReadonlyMap<string, number> | null }): ReactNode {
  const { t } = useI18n();
  return (
    <ul className="level-bars" data-id="level-bars">
      {domains.map((d, i) => {
        const before = previous?.get(d.name);
        return (
          <li key={`${i}-${d.name}`} className="level-bar-row">
            <span className="level-bar-name">
              {d.name} <span className="record-sub">· {t('assessment.level', { level: d.level })}</span>
            </span>
            <span className="level-bar-track">
              <span className="level-bar level-bar-current" style={{ width: `${levelPercent(d.level)}%` }} data-id="level-bar-current" />
            </span>
            {before === undefined ? null : (
              <span className="level-bar-track">
                <span className="level-bar level-bar-previous" style={{ width: `${levelPercent(before)}%` }} data-id="level-bar-previous" />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The chart of `assessment`'s domains, overlaid with `previous` (the assessment before it) when they share domains. */
export function DomainsChart({ assessment, previous }: { readonly assessment: AssessmentHead; readonly previous: AssessmentHead | null }): ReactNode {
  const { t, locale } = useI18n();
  const domains = assessment.domains;
  const before = previousLevels(domains, previous?.domains ?? null);
  const levels = domains.map((d) => `${d.name} ${d.level}/${LEVEL_MAX}`).join(', ');
  const previousText = before ? [...before].map(([name, level]) => `${name} ${level}/${LEVEL_MAX}`).join(', ') : null;
  const label = previousText ? `${t('assessment.chart.aria', { levels })} ${t('assessment.chart.ariaPrevious', { levels: previousText })}` : t('assessment.chart.aria', { levels });
  const titleId = 'assessment-chart-title';
  return (
    <figure className="shell-card chart-card assessment-chart" data-id="assessment-chart" aria-labelledby={titleId}>
      <figcaption>
        <h2 className="card-title" id={titleId}>
          {t('assessment.chart.title')}
        </h2>
      </figcaption>
      <div role="img" aria-label={label} data-id="assessment-chart-image">
        {domains.length >= RADAR_MIN_DOMAINS ? <Radar domains={domains} previous={before} /> : <Bars domains={domains} previous={before} />}
      </div>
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
      <table className="shell-sr-only" data-id="assessment-chart-table">
        <caption>{t('assessment.table.caption')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('assessment.table.domain')}</th>
            <th scope="col">{t('assessment.table.level')}</th>
            <th scope="col">{t('assessment.table.previous')}</th>
          </tr>
        </thead>
        <tbody>
          {domains.map((d, i) => {
            const old = before?.get(d.name);
            return (
              <tr key={`${i}-${d.name}`}>
                <th scope="row">{d.name}</th>
                <td>{d.level}</td>
                <td>{old === undefined ? t('assessment.table.noPrevious') : old}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </figure>
  );
}
