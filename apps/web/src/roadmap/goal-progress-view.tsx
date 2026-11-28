/**
 * What a goal shows at a glance: its criterion in words (an income threshold blurred like every amount), a progress
 * bar with the percentage for everyone, a "reached" badge, and the history of moves to a later year.
 */
import type { ReactNode } from 'react';
import { Money } from '../career/money-visibility';
import { useI18n } from '../i18n';
import type { Goal } from './roadmap-types';

/** Progress as a whole percentage, 0–100. */
export const percentOf = (progress: number): number => Math.round(Math.min(1, Math.max(0, progress)) * 100);

export function GoalCriterion({ goal }: { readonly goal: Goal }): ReactNode {
  const { t } = useI18n();
  switch (goal.kind) {
    case 'income':
      return (
        <p className="record-meta" data-id="goal-criterion">
          {t('roadmap.criterion.income', { field: t(`roadmap.incomeField.${goal.incomeField ?? 'net'}`), year: goal.targetYear })}{' '}
          <Money value={goal.incomeThreshold} unreadable={goal.unreadable} />
        </p>
      );
    case 'position':
      return (
        <p className="record-meta" data-id="goal-criterion">
          {t('roadmap.criterion.position', { title: goal.positionTitle ?? '', year: goal.targetYear })}
        </p>
      );
    case 'skill':
      return (
        <p className="record-meta" data-id="goal-criterion">
          {t('roadmap.criterion.skill', { name: goal.skillName ?? '', level: goal.skillLevel ?? 0 })}
        </p>
      );
    case 'other':
      return (
        <p className="record-meta" data-id="goal-criterion">
          {t('roadmap.criterion.other')}
        </p>
      );
  }
}

export function GoalProgressBar({ goal }: { readonly goal: Goal }): ReactNode {
  const { t } = useI18n();
  const percent = percentOf(goal.progress);
  const label = t('roadmap.progress', { percent });
  return (
    <div className="progress" data-id="goal-progress">
      <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={`${goal.title}: ${label}`}>
        <div className="progress-bar" style={{ width: `${percent}%` }} />
      </div>
      <p className="record-meta">
        {label}
        {goal.achieved ? (
          <span className="badge goal-achieved" data-id="goal-achieved">
            {t('roadmap.achieved')}
          </span>
        ) : null}
      </p>
    </div>
  );
}

export function CarryOverHistory({ goal }: { readonly goal: Goal }): ReactNode {
  const { t } = useI18n();
  if (goal.carryOvers.length === 0) return null;
  return (
    <div className="carry-history" data-id="carry-history">
      <h4 className="nested-title">{t('carry.history')}</h4>
      <ul>
        {goal.carryOvers.map((c) => (
          <li key={c.id} className="record-meta">
            {t('carry.item', { from: c.fromYear, to: c.toYear, reason: c.reason })}
          </li>
        ))}
      </ul>
    </div>
  );
}
