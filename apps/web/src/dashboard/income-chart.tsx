/**
 * The income chart, inline SVG. The drawing is decorative for assistive technology (aria-hidden); the same numbers
 * are in visually hidden tables under it (income by year, then the salary steps), where hidden amounts read as "hidden" like everywhere else. Axis amounts
 * blur with the rest of the money.
 */
import type { ReactNode } from 'react';
import type { CareerSummary } from '../career/career-types';
import { formatDate, todayIso } from '../career/format-date';
import { Money, useMoneyVisibility } from '../career/money-visibility';
import { useI18n } from '../i18n';
import { formatMoneyShort } from '../money';
import { buildIncomeChart, CHART_HEIGHT, CHART_WIDTH, type ChartLine } from './income-chart-model';

function Line({ line, name }: { readonly line: ChartLine; readonly name: 'actual' | 'target' | 'salary' }): ReactNode {
  return (
    <g className={`chart-line chart-${name}`} data-id={`chart-line-${name}`}>
      {line.segments.map((segment, i) => (
        <path key={i} d={segment.d} className={segment.dashed ? 'chart-path chart-dashed' : 'chart-path'} />
      ))}
      {line.points.map((p, i) => (
        <circle
          key={`${p.year}-${i}`}
          cx={p.x}
          cy={p.y}
          r={name === 'salary' ? 3 : 4.5}
          className={p.estimated ? 'chart-point chart-point-estimated' : 'chart-point'}
          data-id={`chart-point-${name}-${p.year}`}
        />
      ))}
    </g>
  );
}

export function IncomeChart({ summary }: { readonly summary: CareerSummary }): ReactNode {
  const { t, locale } = useI18n();
  const { visible } = useMoneyVisibility();
  const model = buildIncomeChart(summary, todayIso());
  const titleId = 'income-chart-title';
  const amountClass = visible ? 'chart-axis-label' : 'chart-axis-label money-blur';
  return (
    <figure className="shell-card chart-card" data-id="income-chart" aria-labelledby={titleId}>
      <figcaption>
        <h2 className="card-title" id={titleId}>
          {t('dash.chartTitle')}
        </h2>
        <p className="card-sub">{t('dash.chartDesc')}</p>
      </figcaption>
      {model === null ? (
        <p className="records-empty" data-id="income-chart-empty">
          {t('dash.chartEmpty')}
        </p>
      ) : (
        <>
          <svg className="chart" viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} aria-hidden="true" focusable="false" data-id="income-chart-svg">
            {(model.actual.points.length > 0 || model.target.points.length > 0 ? model.amountTicks : []).map((tick) => (
              <g key={`a${tick.value}`}>
                <line className="chart-grid" x1={model.plot.left} x2={model.plot.right} y1={tick.at} y2={tick.at} />
                <text className={amountClass} x={model.plot.left - 8} y={tick.at} textAnchor="end" dominantBaseline="middle">
                  {formatMoneyShort(tick.value, locale)}
                </text>
              </g>
            ))}
            {model.salary
              ? model.salaryTicks.map((tick) => (
                  <text key={`s${tick.value}`} className={`${amountClass} chart-salary-label`} x={model.plot.right + 8} y={tick.at} dominantBaseline="middle">
                    {formatMoneyShort(tick.value, locale)}
                  </text>
                ))
              : null}
            <line className="chart-axis" x1={model.plot.left} x2={model.plot.right} y1={model.plot.bottom} y2={model.plot.bottom} />
            {model.yearTicks.map((tick) => (
              <text key={tick.value} className="chart-axis-label" x={tick.at} y={model.plot.bottom + 20} textAnchor="middle">
                {tick.value}
              </text>
            ))}
            {model.salary ? <Line line={model.salary} name="salary" /> : null}
            <Line line={model.target} name="target" />
            <Line line={model.actual} name="actual" />
          </svg>
          <ul className="chart-legend" data-id="income-chart-legend">
            <li>
              <span className="legend-swatch legend-actual" aria-hidden="true" />
              {t('dash.legendActual')}
            </li>
            <li>
              <span className="legend-swatch legend-target" aria-hidden="true" />
              {t('dash.legendTarget')}
            </li>
            {model.salary ? (
              <li>
                <span className="legend-swatch legend-salary" aria-hidden="true" />
                {t('dash.legendSalary')}
              </li>
            ) : null}
            <li>
              <span className="legend-swatch legend-estimated" aria-hidden="true" />
              {t('dash.legendEstimated')}
            </li>
          </ul>
          <table className="shell-sr-only" data-id="income-chart-table">
            <caption>{t('dash.tableCaption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('dash.colYear')}</th>
                <th scope="col">{t('dash.legendActual')}</th>
                <th scope="col">{t('dash.legendTarget')}</th>
              </tr>
            </thead>
            <tbody>
              {summary.incomeSeries.map((p) => (
                <tr key={p.year}>
                  <th scope="row">
                    {p.year}
                    {p.estimated ? ` (${t('common.estimated')})` : ''}
                  </th>
                  <td>
                    <Money value={p.actual.net} unreadable={p.unreadable} />
                  </td>
                  <td>
                    <Money value={p.target.net} unreadable={p.unreadable} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {summary.salarySteps.length > 0 ? (
            <table className="shell-sr-only" data-id="income-chart-salary-table">
              <caption>{t('dash.salaryTableCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('salary.date')}</th>
                  <th scope="col">{t('salary.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.salarySteps.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      {formatDate(s.effectiveOn, locale)}
                      {s.estimated ? ` (${t('common.estimated')})` : ''}
                    </th>
                    <td>
                      <Money value={s.monthlySalary} unreadable={s.unreadable} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      )}
    </figure>
  );
}
