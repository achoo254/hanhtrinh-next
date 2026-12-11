/**
 * /work/items: the concrete things the person is working on. Work being done comes first, then work put aside; finished
 * work is hidden behind a toggle so the list stays about now. Each item carries its project, due date, today's focus and
 * blocker; it can be finished, paused or resumed in one click, time spent on it logged, and a finished one tied to a job
 * saved as a project or achievement of that job (once).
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
import { workTimeApi } from '../work/work-tracking-api';
import { formatDuration, WorkBadges, WorkTabs } from '../work/work-ui';

const FIELDS = ['title', 'note', 'project', 'status', 'positionId', 'startedOn', 'dueOn', 'blocker', 'doneOn'];

/** The job a new item is filed under: the current one (no end date), the latest started first. */
export function currentPositionId(positions: readonly Position[]): string {
  const current = positions.filter((p) => p.endDate === null).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return current[0]?.id ?? '';
}

function WorkForm({
  item,
  positions,
  projects,
  done,
  saved,
}: {
  readonly item: WorkItem | null;
  readonly positions: readonly Position[];
  /** Project names already used, offered as suggestions. */
  readonly projects: readonly string[];
  readonly done: () => void;
  readonly saved: () => void;
}): ReactNode {
  const { t } = useI18n();
  const form = 'work-form';
  const today = todayIso();
  const [v, set] = useFormValues(() => ({
    title: item?.title ?? '',
    note: item?.note ?? '',
    project: item?.project ?? '',
    status: String(item?.status ?? 'doing'),
    positionId: item ? (item.positionId ?? '') : currentPositionId(positions),
    startedOn: item ? (item.startedOn ?? '') : today,
    dueOn: item?.dueOn ?? '',
    focus: item?.focusOn === today,
    blocker: item?.blocker ?? '',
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
    if (v.dueOn !== '' && !isIsoDate(v.dueOn)) errors.dueOn = t('error.dateInvalid');
    // Unreadable private text shows blank: left blank on edit, it is not sent, so what is stored stays.
    const keepText = (value: string): boolean => item?.unreadable === true && textOrNull(value) === null;
    if (status === 'done' && v.doneOn !== '' && !isIsoDate(v.doneOn)) errors.doneOn = t('error.dateInvalid');
    const body: WorkItemInput = {
      ...(keepTitle ? {} : { title: v.title }),
      ...(keepText(v.note) ? {} : { note: textOrNull(v.note) }),
      ...(keepText(v.project) ? {} : { project: textOrNull(v.project) }),
      ...(keepText(v.blocker) ? {} : { blocker: textOrNull(v.blocker) }),
      status,
      positionId: textOrNull(v.positionId),
      startedOn: textOrNull(v.startedOn),
      dueOn: textOrNull(v.dueOn),
      // Ticking keeps an older focus day only when it is today; unticking clears it.
      focusOn: v.focus ? today : null,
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
        <TextField form={form} name="project" label={t('work.project')} hint={t('work.projectHint')} value={v.project} onChange={set('project')} maxLength={100} list="work-projects" error={fieldErrors.project} />
        <datalist id="work-projects">
          {projects.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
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
        <TextField form={form} name="dueOn" type="date" label={t('work.dueOn')} value={v.dueOn} onChange={set('dueOn')} error={fieldErrors.dueOn} />
        {status === 'done' ? (
          <TextField form={form} name="doneOn" type="date" label={t('work.doneOn')} hint={t('work.doneOnHint')} value={v.doneOn} onChange={set('doneOn')} error={fieldErrors.doneOn} />
        ) : null}
      </div>
      {status !== 'done' ? <CheckboxField form={form} name="focus" label={t('work.focusToday')} checked={v.focus} onChange={set('focus')} /> : null}
      <TextAreaField form={form} name="blocker" label={t('work.blocker')} hint={t('work.blockerHint')} value={v.blocker} onChange={set('blocker')} maxLength={1000} rows={2} error={fieldErrors.blocker} />
      <TextAreaField form={form} name="note" label={t('work.note')} value={v.note} onChange={set('note')} maxLength={5000} rows={3} error={fieldErrors.note} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

/** Logs time spent on an item: minutes on a day, today by default. */
function TimeForm({ item, done }: { readonly item: WorkItem; readonly done: (message: string) => void }): ReactNode {
  const { t } = useI18n();
  const form = `work-time-${item.id}`;
  const [v, set] = useFormValues(() => ({ minutes: '', spentOn: todayIso() }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['minutes', 'spentOn']);
  const onSubmit = async (): Promise<void> => {
    const minutes = Number(v.minutes);
    const errors: Record<string, string> = {};
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) errors.minutes = t('work.timeInvalid');
    if (!isIsoDate(v.spentOn)) errors.spentOn = t('error.dateInvalid');
    const ok = await submit(errors, async () => {
      await workTimeApi.create({ workItemId: item.id, spentOn: v.spentOn, minutes });
    });
    if (ok) done(t('work.timeLogged', { duration: formatDuration(minutes, t) }));
  };
  return (
    <form
      className="work-time-form"
      data-id="work-time-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <TextField form={form} name="minutes" type="number" label={t('work.timeMinutes')} value={v.minutes} onChange={set('minutes')} min={1} max={1440} required error={fieldErrors.minutes} />
      <TextField form={form} name="spentOn" type="date" label={t('work.timeDate')} value={v.spentOn} onChange={set('spentOn')} required error={fieldErrors.spentOn} />
      <FormActions form={form} busy={busy} error={formError} saveLabel={t('work.timeSave')} onCancel={() => done('')} />
    </form>
  );
}

/** The one-click moves of an item, logging time on it, and saving a finished one to the journey. */
function WorkActions({ item, reload }: { readonly item: WorkItem; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);
  const [logged, setLogged] = useState('');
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
      {button('work-log-time', t('work.logTime'), t('work.logTimeNamed', { name }), () => {
        setLogged('');
        setLogging((open) => !open);
      })}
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
      {logged ? (
        <p className="record-meta" role="status" data-id="work-time-logged">
          {logged}
        </p>
      ) : null}
      {logging ? (
        <TimeForm
          item={item}
          done={(message) => {
            setLogging(false);
            setLogged(message);
          }}
        />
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
  const today = todayIso();
  const projects = loaded.state === 'ready' ? [...new Set(loaded.data.items.map((item) => item.project).filter((name): name is string => name !== null))].sort() : [];

  const positionName = (positions: readonly Position[], id: string | null): string | null => {
    const p = id === null ? undefined : positions.find((x) => x.id === id);
    return p ? `${p.title}, ${p.company}` : null;
  };

  return (
    <CareerPage id="work-items" title={t('work.title')} lede={t('work.lede')}>
      <WorkTabs />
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
                    <WorkBadges item={item} today={today} />
                  </h2>
                  <p className="record-meta">
                    {[
                      item.project,
                      job,
                      item.startedOn ? t('work.startedMeta', { date: formatDate(item.startedOn, locale) }) : null,
                      item.dueOn && item.status !== 'done' ? t('work.dueMeta', { date: formatDate(item.dueOn, locale) }) : null,
                      item.doneOn ? t('work.doneMeta', { date: formatDate(item.doneOn, locale) }) : null,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(' · ')}
                  </p>
                  {item.blocker && item.status !== 'done' ? <p className="work-blocker">{t('work.report.blocker', { text: item.blocker })}</p> : null}
                  {item.note ? <p className="record-desc">{item.note}</p> : null}
                </>
              );
            }}
            renderForm={(item, done) => <WorkForm item={item} positions={loaded.data.positions} projects={projects} done={done} saved={reload} />}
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
