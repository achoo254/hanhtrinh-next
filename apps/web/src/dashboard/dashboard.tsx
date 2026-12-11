/**
 * Home for a signed-in person: the reminders due now as banners (shown whatever else loads), the income chart and
 * this year's card on top, the count of new recommendations of the skill assessments (only when there are some), the work in progress, then this year's plan and the milestones due in the next 30 days, the journey timeline
 * below. With no data at all yet, the first-run choice instead: fill in the forms, or connect your own AI.
 */
import { useEffect, useMemo, type ReactNode } from 'react';
import { artBySubject, getArt, type ArtOverview } from '../art/art-api';
import { NewRecommendationsCard } from '../assessment/new-recommendations-card';
import type { ArtState } from '../art/art-slot';
import { Link } from 'react-router';
import { useAccount } from '../account';
import { getSummary, journalApi, positionsApi, skillsApi } from '../career/career-api';
import type { CareerSummary, JournalEntry, Position, Skill } from '../career/career-types';
import { MoneyToggle } from '../career/money-visibility';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { useI18n } from '../i18n';
import { ReminderBanners } from '../reminders/reminder-banners';
import { IncomeChart } from './income-chart';
import { PlanCards } from './plan-cards';
import { ThisYearCard } from './this-year-card';
import { WorkCard } from './work-card';
import { Timeline } from './timeline';
import { buildTimeline } from './timeline-model';

interface DashboardData {
  readonly summary: CareerSummary;
  readonly positions: Position[];
  readonly skills: Skill[];
  readonly journal: JournalEntry[];
  /** Null when the pictures could not be read: the timeline still shows, with its default pictures. */
  readonly art: ArtOverview | null;
}

/** How often the dashboard looks again while a picture is waiting to be drawn. */
const ART_POLL_MS = 60_000;

const loadDashboard = async (): Promise<DashboardData> => {
  const [summary, positions, skills, journal, art] = await Promise.all([
    getSummary(),
    positionsApi.list(),
    skillsApi.list(),
    journalApi.list(),
    getArt().catch(() => null),
  ]);
  return { summary, positions, skills, journal, art };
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
  const overview = loaded.state === 'ready' ? loaded.data.art : null;
  const art = useMemo<ArtState | null>(() => (overview ? { bySubject: artBySubject(overview.jobs), engine: overview.engine, reload } : null), [overview, reload]);
  // While a picture waits for the PC, look again every minute, so it appears without a reload once drawn.
  const waiting = overview?.jobs.some((job) => job.status === 'pending' || job.status === 'working') === true;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(reload, ART_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  return (
    <CareerPage id="dashboard" title={title} lede={t('home.signedInLede')} actions={loaded.state === 'ready' && !firstRun ? <MoneyToggle /> : null}>
      <ReminderBanners />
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
          <NewRecommendationsCard />
          <WorkCard />
          <PlanCards />
          <Timeline years={buildTimeline(loaded.data, year)} art={art} />
        </>
      )}
    </CareerPage>
  );
}
