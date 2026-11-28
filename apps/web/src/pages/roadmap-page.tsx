/**
 * /roadmap: goals grouped by horizon (1, 3, 5 years), each with its criterion, a progress bar worked out by the
 * server, its milestones with status switches, "move to next year" when its target year has come unreached, and the
 * history of such moves. Income thresholds are blurred like every amount until revealed.
 */
import type { ReactNode } from 'react';
import { MoneyToggle } from '../career/money-visibility';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { useI18n } from '../i18n';
import { CarryOverPanel } from '../roadmap/carry-over-panel';
import { GoalForm } from '../roadmap/goal-form';
import { GoalMilestones } from '../roadmap/goal-milestones';
import { CarryOverHistory, GoalCriterion, GoalProgressBar } from '../roadmap/goal-progress-view';
import { getPlan, listGoals, removeGoal } from '../roadmap/roadmap-api';
import { GOAL_HORIZONS, type Goal, type GoalHorizon } from '../roadmap/roadmap-types';

interface RoadmapData {
  readonly goals: Goal[];
  /** This year in Vietnam, as the server counts it (decides the default target year of a new goal). */
  readonly year: number;
}

const loadRoadmap = async (): Promise<RoadmapData> => {
  const [goals, plan] = await Promise.all([listGoals(), getPlan()]);
  return { goals, year: plan.year };
};

function HorizonSection({ horizon, data, reload }: { readonly horizon: GoalHorizon; readonly data: RoadmapData; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const goals = data.goals.filter((g) => g.horizon === horizon);
  const titleId = `roadmap-horizon-${horizon}`;
  return (
    <section className="roadmap-group" data-id={`horizon-${horizon}`} aria-labelledby={titleId}>
      <h2 className="section-title" id={titleId}>
        {t(`roadmap.horizon.${horizon}`)}
      </h2>
      <EditableList<Goal>
        name="goal"
        items={goals}
        keyOf={(g) => g.id}
        labelOf={(g) => g.title}
        addLabel={t(`roadmap.add.${horizon}`)}
        emptyText={t('roadmap.empty')}
        renderItem={(g) => (
          <>
            <h3 className="record-title">
              {g.title} <span className="record-sub">· {t('roadmap.targetYear', { year: g.targetYear })}</span>
            </h3>
            <GoalCriterion goal={g} />
            {g.description ? <p className="record-desc">{g.description}</p> : null}
            <GoalProgressBar goal={g} />
            {g.canCarryOver ? <CarryOverPanel goal={g} saved={reload} /> : null}
          </>
        )}
        renderExtra={(g) => (
          <>
            <GoalMilestones goal={g} reload={reload} />
            <CarryOverHistory goal={g} />
          </>
        )}
        renderForm={(g, done) => <GoalForm item={g} horizon={horizon} currentYear={data.year} done={done} saved={reload} />}
        onDelete={async (g) => {
          await removeGoal(g.id);
          reload();
        }}
      />
    </section>
  );
}

export function RoadmapPage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(loadRoadmap);
  return (
    <CareerPage id="roadmap" title={t('roadmap.title')} lede={t('roadmap.lede')} actions={<MoneyToggle />}>
      {loaded.state === 'ready' ? (
        <div className="roadmap-groups">
          {GOAL_HORIZONS.map((horizon) => (
            <HorizonSection key={horizon} horizon={horizon} data={loaded.data} reload={reload} />
          ))}
        </div>
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
