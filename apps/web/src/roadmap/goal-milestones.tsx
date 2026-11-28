/**
 * The milestones of a goal: add, change and delete in place, and a status switch on each (a "done" checkbox, and
 * drop / restore). A change reloads the page, so the goal's progress follows at once.
 */
import { useState, type ReactNode } from 'react';
import { errorMessage } from '../career/api-error-message';
import { formatDate, isIsoDate, todayIso } from '../career/format-date';
import { EditableList } from '../components/editable-list';
import { FormActions, TextField } from '../components/form-fields';
import { textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { createMilestone, removeMilestone, updateMilestone } from './roadmap-api';
import type { Goal, Milestone, MilestoneStatus } from './roadmap-types';

function MilestoneForm({ goalId, item, done, saved }: { readonly goalId: string; readonly item: Milestone | null; readonly done: () => void; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'milestone-form';
  const [v, set] = useFormValues(() => ({ title: item?.title ?? '', dueOn: item?.dueOn ?? todayIso(), note: item?.note ?? '' }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['title', 'dueOn', 'note']);
  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.title.trim() === '') errors.title = t('common.required');
    if (v.dueOn === '') errors.dueOn = t('common.required');
    else if (!isIsoDate(v.dueOn)) errors.dueOn = t('error.dateInvalid');
    const body = { title: v.title.trim(), dueOn: v.dueOn, note: textOrNull(v.note) };
    const ok = await submit(errors, async () => {
      if (item) await updateMilestone(goalId, item.id, body);
      else await createMilestone(goalId, body);
    });
    if (ok) {
      saved();
      done();
    }
  };
  return (
    <form
      className="record-form"
      data-id={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="title" label={t('milestones.name')} value={v.title} onChange={set('title')} required maxLength={300} error={fieldErrors.title} />
        <TextField form={form} name="dueOn" type="date" label={t('milestones.due')} value={v.dueOn} onChange={set('dueOn')} required error={fieldErrors.dueOn} />
      </div>
      <TextField form={form} name="note" label={t('milestones.note')} value={v.note} onChange={set('note')} maxLength={2000} error={fieldErrors.note} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

/** "Done" checkbox and drop / restore button of one milestone. */
function StatusSwitch({ milestone, reload }: { readonly milestone: Milestone; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setStatus = async (status: MilestoneStatus): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await updateMilestone(milestone.goalId, milestone.id, { status });
      reload();
    } catch (failure) {
      setError(errorMessage(failure, t));
    } finally {
      setBusy(false);
    }
  };
  const dropped = milestone.status === 'dropped';
  return (
    <span className="milestone-status">
      <label className="milestone-check">
        <input
          type="checkbox"
          checked={milestone.status === 'done'}
          disabled={busy || dropped}
          onChange={(event) => void setStatus(event.target.checked ? 'done' : 'todo')}
          aria-label={t('milestones.doneNamed', { name: milestone.title })}
          data-id="milestone-done"
        />
        <span aria-hidden="true">{t('milestones.done')}</span>
      </label>
      <button
        type="button"
        className="shell-btn btn-secondary btn-small"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void setStatus(dropped ? 'todo' : 'dropped')}
        aria-label={t(dropped ? 'milestones.restoreNamed' : 'milestones.dropNamed', { name: milestone.title })}
        data-id={dropped ? 'milestone-restore' : 'milestone-drop'}
      >
        {t(dropped ? 'milestones.restore' : 'milestones.drop')}
      </button>
      {error ? (
        <span className="form-error" role="alert" data-id="milestone-status-error">
          {error}
        </span>
      ) : null}
    </span>
  );
}

export function GoalMilestones({ goal, reload }: { readonly goal: Goal; readonly reload: () => void }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <div className="nested-section" data-id="milestones">
      <h4 className="nested-title">{t('milestones.title')}</h4>
      <EditableList<Milestone>
        name="milestone"
        nested
        items={goal.milestones}
        keyOf={(m) => m.id}
        labelOf={(m) => m.title}
        addLabel={t('milestones.add')}
        emptyText={t('milestones.empty')}
        renderItem={(m) => (
          <div className={`milestone milestone-${m.status}`} data-id={`milestone-${m.status}`}>
            <p className="record-line">
              <b className="milestone-title">{m.title}</b>
              <span className="record-meta"> · {t('milestones.dueOn', { date: formatDate(m.dueOn, locale) })}</span>
              {m.status === 'dropped' ? <span className="badge badge-muted">{t('milestones.dropped')}</span> : null}
              {m.note ? <span className="record-desc">{m.note}</span> : null}
            </p>
            <StatusSwitch milestone={m} reload={reload} />
          </div>
        )}
        renderForm={(m, done) => <MilestoneForm goalId={goal.id} item={m} done={done} saved={reload} />}
        onDelete={async (m) => {
          await removeMilestone(goal.id, m.id);
          reload();
        }}
      />
    </div>
  );
}
