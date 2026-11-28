/**
 * The dashboard's two roadmap cards: "This year's plan" (goals whose target year is this year, each with its progress)
 * and "Upcoming milestones (30 days)" (milestones still to do, soonest first, with the days left). Both link to the
 * roadmap, where goals and milestones are edited. The plan loads on its own, so a failure there leaves the rest of the
 * dashboard standing.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatDate } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { LoadState } from '../components/career-page';
import { useI18n } from '../i18n';
import { getPlan } from '../roadmap/roadmap-api';
import { GoalProgressBar } from '../roadmap/goal-progress-view';
import type { Plan } from '../roadmap/roadmap-types';

/** Whole days from one YYYY-MM-DD date to a later one. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function ThisYearPlanCard({ plan }: { readonly plan: Plan }): ReactNode {
  const { t } = useI18n();
  const achieved = plan.thisYear.filter((g) => g.achieved).length;
  return (
    <section className="shell-card plan-card" data-id="plan-this-year" aria-labelledby="plan-this-year-title">
      <h2 className="card-title" id="plan-this-year-title">
        {t('plan.thisYearTitle')}
      </h2>
      {plan.thisYear.length === 0 ? (
        <p className="records-empty">
          {t('plan.thisYearEmpty')}{' '}
          <Link to="/roadmap" data-id="plan-add-goal">
            {t('plan.addGoal')}
          </Link>
        </p>
      ) : (
        <>
          <p className="record-meta" data-id="plan-achieved-count">
            {t('plan.achievedCount', { achieved, total: plan.thisYear.length })}
          </p>
          <ul className="plan-list">
            {plan.thisYear.map((goal) => (
              <li key={goal.id} data-id="plan-goal">
                <p className="plan-item-title">{goal.title}</p>
                <GoalProgressBar goal={goal} />
              </li>
            ))}
          </ul>
          <Link to="/roadmap" data-id="plan-open-roadmap">
            {t('plan.openRoadmap')}
          </Link>
        </>
      )}
    </section>
  );
}

export function UpcomingMilestonesCard({ plan }: { readonly plan: Plan }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <section className="shell-card plan-card" data-id="plan-upcoming" aria-labelledby="plan-upcoming-title">
      <h2 className="card-title" id="plan-upcoming-title">
        {t('plan.upcomingTitle')}
      </h2>
      {plan.upcoming.length === 0 ? (
        <p className="records-empty" data-id="plan-upcoming-empty">
          {t('plan.upcomingEmpty')}
        </p>
      ) : (
        <ul className="plan-list">
          {plan.upcoming.map((m) => {
            const days = daysBetween(plan.today, m.dueOn);
            return (
              <li key={m.id} data-id="plan-milestone">
                <p className="plan-item-title">{m.title}</p>
                <p className="record-meta">
                  {m.goalTitle} · {formatDate(m.dueOn, locale)} · {days <= 0 ? t('plan.dueToday') : t('plan.daysLeft', { days })}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function PlanCards(): ReactNode {
  const { loaded, reload } = useLoader(getPlan);
  return (
    <div className="plan-grid" data-id="dashboard-plan">
      {loaded.state === 'ready' ? (
        <>
          <ThisYearPlanCard plan={loaded.data} />
          <UpcomingMilestonesCard plan={loaded.data} />
        </>
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </div>
  );
}
