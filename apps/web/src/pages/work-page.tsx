/**
 * /work: the concrete things the person is working on. Work being done comes first, then work put aside; finished work
 * is hidden behind a toggle so the list stays about now. Each item can be finished, paused or resumed in one click, and
 * a finished one tied to a job can be saved as a project or achievement of that job (once).
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../career/api-error-message';
import { positionsApi } from '../career/career-api';
import type { AchievementKind, Position } from '../career/career-types';
import { formatDate, isIsoDate, todayIso } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { CheckboxField, FormActions, SelectField, TextAreaField, TextField } from '../components/form-fields';
import { textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { promoteWorkItem, WORK_ITEM_STATUSES, workItemsApi, type WorkItem, type WorkItemInput, type WorkItemStatus } from '../work/work-items-api';

const FIELDS = ['title', 'note', 'status', 'positionId', 'startedOn', 'doneOn'];

/** The job a new item is filed under: the current one (no end date), the latest started first. */
export function currentPositionId(positions: readonly Position[]): string {
  const current = positions.filter((p) => p.endDate === null).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return current[0]?.id ?? '';
}

function WorkForm({
  item,
  positions,
  done,
  saved,
}: {
  readonly item: WorkItem | null;
  readonly positions: readonly Position[];
  readonly done: () => void;
  readonly saved: () => void;
}): ReactNode {
  const { t } = useI18n();
  const form = 'work-form';
  const [v, set] = useFormValues(() => ({
    title: item?.title ?? '',
    note: item?.note ?? '',
    status: String(item?.status ?? 'doing'),
    positionId: item ? (item.positionId ?? '') : currentPositionId(positions),
    startedOn: item ? (item.startedOn ?? '') : todayIso(),
    doneOn: item?.doneOn ?? '',
  }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(FIELDS);
  const status: WorkItemStatus = WORK_ITEM_STATUSES.find((s) => s === v.status) ?? 'doing';

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    // An unreadable title shows blank: left blank on edit, it is not sent, so what is stored stays.
    const keepTitle = item?.unreadable === true && v.title.trim() === '';
    if (v.title.trim() === '' && !keepTitle) errors.title = t('common.required');
    if (v.startedOn !== '' && !isIsoDate(v.startedOn)) errors.startedOn = t('error.dateInvalid');
    if (status === 'done' && v.doneOn !== '' && !isIsoDate(v.doneOn)) errors.doneOn = t('error.dateInvalid');
    const body: WorkItemInput = {
      ...(keepTitle ? {} : { title: v.title }),
      ...(item?.unreadable === true && textOrNull(v.note) === null ? {} : { note: textOrNull(v.note) }),
      status,
      positionId: textOrNull(v.positionId),
      startedOn: textOrNull(v.startedOn),
      // Blank lets the server keep the stored date, or take today when the item becomes done.
      ...(status === 'done' && v.doneOn !== '' ? { doneOn: v.doneOn } : {}),
    };
    const ok = await submit(errors, async () => {
      if (item) await workItemsApi.update(item.id, body);
      else await workItemsApi.create(body);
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
      {item?.unreadable ? (
        <p className="notice notice-warning" role="status">
          {t('text.unreadableItem')}
        </p>
      ) : null}
      <TextField form={form} name="title" label={t('work.fieldTitle')} value={v.title} onChange={set('title')} maxLength={300} required={!item?.unreadable} error={fieldErrors.title} />
      <div className="form-grid">
        <SelectField
          form={form}
          name="status"
          label={t('work.status')}
          value={v.status}
          onChange={set('status')}
          required
          options={WORK_ITEM_STATUSES.map((s) => ({ value: s, label: t(`work.status.${s}`) }))}
        />
        <SelectField
          form={form}
          name="positionId"
          label={t('work.position')}
          value={v.positionId}
          onChange={set('positionId')}
          error={fieldErrors.positionId}
          options={[{ value: '', label: t('work.noPosition') }, ...positions.map((p) => ({ value: p.id, label: `${p.title}, ${p.company}` }))]}
        />
        <TextField form={form} name="startedOn" type="date" label={t('work.startedOn')} value={v.startedOn} onChange={set('startedOn')} error={fieldErrors.startedOn} />
        {status === 'done' ? (
          <TextField form={form} name="doneOn" type="date" label={t('work.doneOn')} hint={t('work.doneOnHint')} value={v.doneOn} onChange={set('doneOn')} error={fieldErrors.doneOn} />
        ) : null}
      </div>
      <TextAreaField form={form} name="note" label={t('work.note')} value={v.note} onChange={set('note')} maxLength={5000} rows={3} error={fieldErrors.note} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

/** The one-click moves of an item, and saving a finished one to the journey. */
function WorkActions({ item, reload }: { readonly item: WorkItem; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = item.title ?? t('work.unreadable');

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      reload();
    } catch (caught) {
      setError(errorMessage(caught, t));
    } finally {
      setBusy(false);
    }
  };
  const move = (status: WorkItemStatus) => () => void run(() => workItemsApi.update(item.id, { status }));
  const promote = (kind: AchievementKind) => () => void run(() => promoteWorkItem(item.id, kind));

  const button = (id: string, label: string, ariaLabel: string, onClick: () => void): ReactNode => (
    <button type="button" className="shell-btn btn-secondary btn-small" data-id={id} aria-label={ariaLabel} disabled={busy} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <div className="record-actions" data-id="work-actions">
      {item.status !== 'done' ? button('work-done', t('work.markDone'), t('work.markDoneNamed', { name }), move('done')) : null}
      {item.status === 'doing' ? button('work-pause', t('work.pause'), t('work.pauseNamed', { name }), move('paused')) : null}
      {item.status !== 'doing' ? button('work-resume', t('work.resume'), t('work.resumeNamed', { name }), move('doing')) : null}
      {item.status === 'done' && item.positionId !== null && item.achievementId === null && !item.unreadable ? (
        <>
          {button('work-to-project', t('work.toProject'), `${t('work.toProject')}: ${name}`, promote('project'))}
          {button('work-to-achievement', t('work.toAchievement'), `${t('work.toAchievement')}: ${name}`, promote('achievement'))}
        </>
      ) : null}
      {item.achievementId !== null ? (
        <span className="record-meta" data-id="work-promoted">
          {t('work.promoted')} <Link to="/positions">{t('work.openPositions')}</Link>
        </span>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const loadWorkPage = async (): Promise<{ readonly items: WorkItem[]; readonly positions: Position[] }> => {
  const [items, positions] = await Promise.all([workItemsApi.list(), positionsApi.list()]);
  return { items, positions };
};

export function WorkPage(): ReactNode {
  const { t, locale } = useI18n();
  const { loaded, reload } = useLoader(loadWorkPage);
  const [showDone, setShowDone] = useState(false);

  const positionName = (positions: readonly Position[], id: string | null): string | null => {
    const p = id === null ? undefined : positions.find((x) => x.id === id);
    return p ? `${p.title}, ${p.company}` : null;
  };

  return (
    <CareerPage id="work" title={t('work.title')} lede={t('work.lede')}>
      {loaded.state === 'ready' ? (
        <>
          <EditableList<WorkItem>
            name="work"
            items={loaded.data.items.filter((item) => showDone || item.status !== 'done')}
            keyOf={(item) => item.id}
            labelOf={(item) => item.title ?? t('work.unreadable')}
            addLabel={t('work.add')}
            emptyText={t('work.empty')}
            renderItem={(item) => {
              const job = positionName(loaded.data.positions, item.positionId);
              return (
                <>
                  <h2 className="record-title">
                    {item.title ?? t('work.unreadable')}
                    <span className={item.status === 'doing' ? 'badge' : 'badge badge-muted'} data-id="work-status">
                      {t(`work.status.${item.status}`)}
                    </span>
                  </h2>
                  <p className="record-meta">
                    {[
                      job,
                      item.startedOn ? t('work.startedMeta', { date: formatDate(item.startedOn, locale) }) : null,
                      item.doneOn ? t('work.doneMeta', { date: formatDate(item.doneOn, locale) }) : null,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(' · ')}
                  </p>
                  {item.note ? <p className="record-desc">{item.note}</p> : null}
                </>
              );
            }}
            renderForm={(item, done) => <WorkForm item={item} positions={loaded.data.positions} done={done} saved={reload} />}
            renderExtra={(item) => <WorkActions item={item} reload={reload} />}
            onDelete={async (item) => {
              await workItemsApi.remove(item.id);
              reload();
            }}
          />
          {loaded.data.items.some((item) => item.status === 'done') ? (
            <CheckboxField
              form="work-filter"
              name="showDone"
              label={t('work.showDone', { count: loaded.data.items.filter((item) => item.status === 'done').length })}
              checked={showDone}
              onChange={setShowDone}
            />
          ) : null}
        </>
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
