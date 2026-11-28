/**
 * Home for a signed-in person: the income chart and this year's card on top, then this year's plan and the
 * milestones due in the next 30 days, the journey timeline below. With no
 * data at all yet, the first-run choice instead: fill in the forms, or connect your own AI.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAccount } from '../account';
import { getSummary, journalApi, positionsApi, skillsApi } from '../career/career-api';
import type { CareerSummary, JournalEntry, Position, Skill } from '../career/career-types';
import { MoneyToggle } from '../career/money-visibility';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { useI18n } from '../i18n';
import { IncomeChart } from './income-chart';
import { PlanCards } from './plan-cards';
import { ThisYearCard } from './this-year-card';
import { Timeline } from './timeline';
import { buildTimeline } from './timeline-model';

interface DashboardData {
  readonly summary: CareerSummary;
  readonly positions: Position[];
  readonly skills: Skill[];
  readonly journal: JournalEntry[];
}

const loadDashboard = async (): Promise<DashboardData> => {
  const [summary, positions, skills, journal] = await Promise.all([getSummary(), positionsApi.list(), skillsApi.list(), journalApi.list()]);
  return { summary, positions, skills, journal };
};

/** Nothing recorded yet: no income, salary step, job, skill or journal line. */
export function isFirstRun(data: DashboardData): boolean {
  return (
    data.summary.incomeSeries.length === 0 &&
    data.summary.salarySteps.length === 0 &&
    data.summary.skillCount === 0 &&
    data.positions.length === 0 &&
    data.skills.length === 0 &&
    data.journal.length === 0
  );
}

export function EmptyState(): ReactNode {
  const { t } = useI18n();
  return (
    <section className="empty-state" data-id="empty-state" aria-labelledby="empty-title">
      <h2 className="section-title" id="empty-title">
        {t('empty.title')}
      </h2>
      <p className="page-lede">{t('empty.lede')}</p>
      <div className="empty-paths">
        <div className="shell-card empty-path" data-id="empty-path-form">
          <h3 className="card-title">{t('empty.form.title')}</h3>
          <p>{t('empty.form.text')}</p>
          <Link className="shell-btn shell-btn-primary" to="/positions" data-id="empty-form-cta">
            {t('empty.form.cta')}
          </Link>
        </div>
        <div className="shell-card empty-path" data-id="empty-path-ai">
          <h3 className="card-title">{t('empty.ai.title')}</h3>
          <p>{t('empty.ai.text')}</p>
          <Link className="shell-btn btn-secondary" to="/connect-ai" data-id="empty-ai-cta">
            {t('empty.ai.cta')}
          </Link>
        </div>
      </div>
    </section>
  );
}

export function Dashboard(): ReactNode {
  const { t } = useI18n();
  const { me } = useAccount();
  const { loaded, reload } = useLoader(loadDashboard);
  const year = new Date().getFullYear();
  const title = me?.name ? t('home.greeting', { name: me.name }) : t('home.greetingNoName');
  const firstRun = loaded.state === 'ready' && isFirstRun(loaded.data);
  return (
    <CareerPage id="dashboard" title={title} lede={t('home.signedInLede')} actions={loaded.state === 'ready' && !firstRun ? <MoneyToggle /> : null}>
      {loaded.state !== 'ready' ? (
        <LoadState loaded={loaded} onRetry={reload} />
      ) : firstRun ? (
        <EmptyState />
      ) : (
        <>
          <div className="dash-grid" data-id="dashboard-top">
            <IncomeChart summary={loaded.data.summary} />
            <ThisYearCard summary={loaded.data.summary} year={year} />
          </div>
          <PlanCards />
          <Timeline years={buildTimeline(loaded.data, year)} />
        </>
      )}
    </CareerPage>
  );
}
