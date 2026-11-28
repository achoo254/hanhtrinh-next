/**
 * "This year": net income so far against the year's target, the monthly salary in force today (a planned future
 * change does not count; an unreadable one says so) and the number of skills. The roadmap progress card joins it once
 * roadmaps exist; until then nothing is shown for it.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { currentSalaryStep, type CareerSummary } from '../career/career-types';
import { todayIso } from '../career/format-date';
import { Money } from '../career/money-visibility';
import { useI18n } from '../i18n';

export function ThisYearCard({ summary, year }: { readonly summary: CareerSummary; readonly year: number }): ReactNode {
  const { t } = useI18n();
  const point = summary.incomeSeries.find((p) => p.year === year);
  const latestSalary = currentSalaryStep(summary.salarySteps, todayIso());
  const actual = point?.actual.net ?? null;
  const target = point?.target.net ?? null;
  const percent = actual !== null && target !== null && target > 0 ? Math.round((actual / target) * 100) : null;
  return (
    <section className="shell-card this-year" data-id="this-year" aria-labelledby="this-year-title">
      <h2 className="card-title" id="this-year-title">
        {t('dash.thisYear', { year })}
      </h2>
      {point ? (
        <>
          <dl className="stat-list">
            <div className="stat" data-id="this-year-actual">
              <dt>{t('dash.thisYearActual')}</dt>
              <dd className="stat-value">
                <Money value={actual} unreadable={point.unreadable} />
              </dd>
            </div>
            <div className="stat" data-id="this-year-target">
              <dt>{t('dash.thisYearTarget')}</dt>
              <dd className="stat-value">
                <Money value={target} unreadable={point.unreadable} />
              </dd>
            </div>
          </dl>
          {percent !== null ? (
            <div className="progress" data-id="this-year-progress">
              <div className="progress-track" aria-hidden="true">
                <div className="progress-bar" style={{ width: `${Math.min(100, percent)}%` }} />
              </div>
              <p className="record-meta">{t('dash.thisYearProgress', { percent })}</p>
            </div>
          ) : null}
        </>
      ) : (
        <p className="records-empty">
          {t('dash.thisYearNone')}{' '}
          <Link to="/income" data-id="this-year-add">
            {t('dash.thisYearAdd')}
          </Link>
        </p>
      )}
      <dl className="stat-list">
        {latestSalary ? (
          <div className="stat" data-id="this-year-salary">
            <dt>{t('dash.salaryNow')}</dt>
            <dd className="stat-value">
              <Money value={latestSalary.monthlySalary} unreadable={latestSalary.unreadable} />
            </dd>
          </div>
        ) : null}
        <div className="stat" data-id="this-year-skills">
          <dt>{t('nav.skills')}</dt>
          <dd className="stat-value">{t('dash.skillCount', { count: summary.skillCount })}</dd>
        </div>
      </dl>
    </section>
  );
}
