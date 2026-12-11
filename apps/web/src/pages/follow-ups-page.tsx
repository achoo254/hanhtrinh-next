/**
 * /work/follow-ups: decisions taken, meetings held and tasks to chase, open ones first (soonest due first). Each can be
 * closed or reopened in one click; closed ones hide behind a toggle so the list stays about what is still waiting.
 */
import { useState, type ReactNode } from 'react';
import { errorMessage } from '../career/api-error-message';
import { formatDate, isIsoDate, todayIso } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { CheckboxField, FormActions, SelectField, TextAreaField, TextField } from '../components/form-fields';
import { textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { workItemsApi, type WorkItem } from '../work/work-items-api';
import { FOLLOW_UP_KINDS, followUpsApi, type FollowUp, type FollowUpInput, type FollowUpKind } from '../work/work-tracking-api';
import { WorkTabs } from '../work/work-ui';

const FIELDS = ['kind', 'title', 'note', 'workItemId', 'happenedOn', 'dueOn', 'doneOn'];

function FollowUpForm({
  followUp,
  items,
  done,
  saved,
}: {
  readonly followUp: FollowUp | null;
  readonly items: readonly WorkItem[];
  readonly done: () => void;
  readonly saved: () => void;
}): ReactNode {
  const { t } = useI18n();
  const form = 'follow-up-form';
  const [v, set] = useFormValues(() => ({
    kind: String(followUp?.kind ?? 'task'),
    title: followUp?.title ?? '',
    note: followUp?.note ?? '',
    workItemId: followUp?.workItemId ?? '',
    happenedOn: followUp?.happenedOn ?? todayIso(),
    dueOn: followUp?.dueOn ?? '',
  }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(FIELDS);
  const kind: FollowUpKind = FOLLOW_UP_KINDS.find((k) => k === v.kind) ?? 'task';
  // An item can be linked while unfinished; the one already linked stays offered even when finished.
  const offered = items.filter((item) => item.status !== 'done' || item.id === followUp?.workItemId);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    const keepTitle = followUp?.unreadable === true && v.title.trim() === '';
    if (v.title.trim() === '' && !keepTitle) errors.title = t('common.required');
    if (!isIsoDate(v.happenedOn)) errors.happenedOn = t('error.dateInvalid');
    if (v.dueOn !== '' && !isIsoDate(v.dueOn)) errors.dueOn = t('error.dateInvalid');
    const body: FollowUpInput = {
      kind,
      ...(keepTitle ? {} : { title: v.title }),
      ...(followUp?.unreadable === true && textOrNull(v.note) === null ? {} : { note: textOrNull(v.note) }),
      workItemId: textOrNull(v.workItemId),
      happenedOn: v.happenedOn,
      dueOn: textOrNull(v.dueOn),
    };
    const ok = await submit(errors, async () => {
      if (followUp) await followUpsApi.update(followUp.id, body);
      else await followUpsApi.create(body);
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
      {followUp?.unreadable ? (
        <p className="notice notice-warning" role="status">
          {t('text.unreadableItem')}
        </p>
      ) : null}
      <div className="form-grid">
        <SelectField
          form={form}
          name="kind"
          label={t('work.fu.kind')}
          value={v.kind}
          onChange={set('kind')}
          required
          options={FOLLOW_UP_KINDS.map((k) => ({ value: k, label: t(`work.fu.kind.${k}`) }))}
        />
        <SelectField
          form={form}
          name="workItemId"
          label={t('work.fu.item')}
          value={v.workItemId}
          onChange={set('workItemId')}
          error={fieldErrors.workItemId}
          options={[{ value: '', label: t('work.fu.noItem') }, ...offered.map((item) => ({ value: item.id, label: item.title ?? t('work.unreadable') }))]}
        />
      </div>
      <TextField form={form} name="title" label={t('work.fu.fieldTitle')} value={v.title} onChange={set('title')} maxLength={300} required={!followUp?.unreadable} error={fieldErrors.title} />
      <div className="form-grid">
        <TextField form={form} name="happenedOn" type="date" label={t('work.fu.happenedOn')} value={v.happenedOn} onChange={set('happenedOn')} required error={fieldErrors.happenedOn} />
        <TextField form={form} name="dueOn" type="date" label={t('work.fu.dueOn')} value={v.dueOn} onChange={set('dueOn')} error={fieldErrors.dueOn} />
      </div>
      <TextAreaField form={form} name="note" label={t('work.fu.note')} value={v.note} onChange={set('note')} maxLength={5000} rows={3} error={fieldErrors.note} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

/** Closes an open follow-up (today) or reopens a closed one. */
function FollowUpActions({ followUp, reload }: { readonly followUp: FollowUp; readonly reload: () => void }): ReactNode {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = followUp.title ?? t('work.fu.unreadable');
  const open = followUp.doneOn === null;
  const toggle = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await followUpsApi.update(followUp.id, { doneOn: open ? todayIso() : null });
      reload();
    } catch (caught) {
      setError(errorMessage(caught, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="record-actions" data-id="follow-up-actions">
      <button
        type="button"
        className="shell-btn btn-secondary btn-small"
        data-id={open ? 'follow-up-close' : 'follow-up-reopen'}
        aria-label={open ? t('work.fu.closeNamed', { name }) : t('work.fu.reopenNamed', { name })}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {open ? t('work.fu.close') : t('work.fu.reopen')}
      </button>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const loadFollowUpsPage = async (): Promise<{ readonly followUps: FollowUp[]; readonly items: WorkItem[] }> => {
  const [followUps, items] = await Promise.all([followUpsApi.list(), workItemsApi.list()]);
  return { followUps, items };
};

export function FollowUpsPage(): ReactNode {
  const { t, locale } = useI18n();
  const { loaded, reload } = useLoader(loadFollowUpsPage);
  const [showDone, setShowDone] = useState(false);
  const today = todayIso();

  return (
    <CareerPage id="follow-ups" title={t('work.fu.title')} lede={t('work.fu.lede')}>
      <WorkTabs />
      {loaded.state === 'ready' ? (
        <>
          <EditableList<FollowUp>
            name="follow-up"
            items={loaded.data.followUps.filter((followUp) => showDone || followUp.doneOn === null)}
            keyOf={(followUp) => followUp.id}
            labelOf={(followUp) => followUp.title ?? t('work.fu.unreadable')}
            addLabel={t('work.fu.add')}
            emptyText={t('work.fu.empty')}
            renderItem={(followUp) => {
              const item = followUp.workItemId === null ? undefined : loaded.data.items.find((x) => x.id === followUp.workItemId);
              const overdue = followUp.doneOn === null && followUp.dueOn !== null && followUp.dueOn < today;
              return (
                <>
                  <h2 className="record-title">
                    {followUp.title ?? t('work.fu.unreadable')}
                    <span className="work-badges">
                      <span className="badge badge-muted" data-id="follow-up-kind">
                        {t(`work.fu.kind.${followUp.kind}`)}
                      </span>
                      {overdue ? <span className="badge badge-risk">{t('work.ov.overdue')}</span> : null}
                    </span>
                  </h2>
                  <p className="record-meta">
                    {[
                      item ? (item.title ?? t('work.unreadable')) : null,
                      formatDate(followUp.happenedOn, locale),
                      followUp.dueOn && followUp.doneOn === null ? t('work.dueMeta', { date: formatDate(followUp.dueOn, locale) }) : null,
                      followUp.doneOn ? t('work.fu.doneMeta', { date: formatDate(followUp.doneOn, locale) }) : null,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(' · ')}
                  </p>
                  {followUp.note ? <p className="record-desc">{followUp.note}</p> : null}
                </>
              );
            }}
            renderForm={(followUp, done) => <FollowUpForm followUp={followUp} items={loaded.data.items} done={done} saved={reload} />}
            renderExtra={(followUp) => <FollowUpActions followUp={followUp} reload={reload} />}
            onDelete={async (followUp) => {
              await followUpsApi.remove(followUp.id);
              reload();
            }}
          />
          {loaded.data.followUps.some((followUp) => followUp.doneOn !== null) ? (
            <CheckboxField
              form="follow-up-filter"
              name="showDone"
              label={t('work.fu.showDone', { count: loaded.data.followUps.filter((followUp) => followUp.doneOn !== null).length })}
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
