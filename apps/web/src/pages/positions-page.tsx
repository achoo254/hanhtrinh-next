/** /positions: jobs, each with its projects and achievements, added and changed in place. */
import type { ReactNode } from 'react';
import { achievementsApi, positionsApi } from '../career/career-api';
import { ACHIEVEMENT_KINDS, type Achievement, type AchievementKind, type Position } from '../career/career-types';
import { formatDate, formatMonth, isIsoDate } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { CheckboxField, FormActions, SelectField, TextAreaField, TextField } from '../components/form-fields';
import { dateOrNull, textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';

const POSITION_FIELDS = ['company', 'title', 'startDate', 'endDate', 'description', 'leaveReason', 'estimated'];
const ACHIEVEMENT_FIELDS = ['kind', 'title', 'description', 'achievedOn'];

function PositionForm({ item, done, saved }: { readonly item: Position | null; readonly done: () => void; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'position-form';
  const [v, set] = useFormValues(() => ({
    company: item?.company ?? '',
    title: item?.title ?? '',
    startDate: item?.startDate ?? '',
    endDate: item?.endDate ?? '',
    description: item?.description ?? '',
    leaveReason: item?.leaveReason ?? '',
    estimated: item?.estimated ?? false,
  }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(POSITION_FIELDS);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.company.trim() === '') errors.company = t('common.required');
    if (v.title.trim() === '') errors.title = t('common.required');
    if (v.startDate === '') errors.startDate = t('common.required');
    else if (!isIsoDate(v.startDate)) errors.startDate = t('error.dateInvalid');
    if (v.endDate !== '' && !isIsoDate(v.endDate)) errors.endDate = t('error.dateInvalid');
    else if (v.endDate !== '' && v.startDate !== '' && v.endDate < v.startDate) errors.endDate = t('positions.endBeforeStart');
    const body = {
      company: v.company.trim(),
      title: v.title.trim(),
      startDate: v.startDate,
      endDate: dateOrNull(v.endDate),
      description: textOrNull(v.description),
      leaveReason: textOrNull(v.leaveReason),
      estimated: v.estimated,
    };
    const ok = await submit(errors, async () => {
      if (item) await positionsApi.update(item.id, body);
      else await positionsApi.create(body);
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
        <TextField form={form} name="company" label={t('positions.company')} value={v.company} onChange={set('company')} required maxLength={200} error={fieldErrors.company} />
        <TextField form={form} name="title" label={t('positions.role')} value={v.title} onChange={set('title')} required maxLength={200} error={fieldErrors.title} />
        <TextField form={form} name="startDate" type="date" label={t('positions.start')} value={v.startDate} onChange={set('startDate')} required error={fieldErrors.startDate} />
        <TextField
          form={form}
          name="endDate"
          type="date"
          label={t('positions.end')}
          hint={t('positions.endHint')}
          value={v.endDate}
          onChange={set('endDate')}
          error={fieldErrors.endDate}
        />
      </div>
      <TextAreaField form={form} name="description" label={t('positions.description')} value={v.description} onChange={set('description')} maxLength={5000} error={fieldErrors.description} />
      <TextAreaField form={form} name="leaveReason" label={t('positions.leaveReason')} value={v.leaveReason} onChange={set('leaveReason')} maxLength={2000} rows={2} error={fieldErrors.leaveReason} />
      <CheckboxField form={form} name="estimated" label={t('common.estimated')} hint={t('common.estimatedHint')} checked={v.estimated} onChange={set('estimated')} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

function AchievementForm({
  positionId,
  item,
  done,
  saved,
}: {
  readonly positionId: string;
  readonly item: Achievement | null;
  readonly done: () => void;
  readonly saved: () => void;
}): ReactNode {
  const { t } = useI18n();
  const form = 'achievement-form';
  const [v, set] = useFormValues(() => ({
    kind: String(item?.kind ?? 'project'),
    title: item?.title ?? '',
    description: item?.description ?? '',
    achievedOn: item?.achievedOn ?? '',
  }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(ACHIEVEMENT_FIELDS);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.title.trim() === '') errors.title = t('common.required');
    if (v.achievedOn !== '' && !isIsoDate(v.achievedOn)) errors.achievedOn = t('error.dateInvalid');
    const kind: AchievementKind = ACHIEVEMENT_KINDS.find((k) => k === v.kind) ?? 'project';
    const body = { kind, title: v.title.trim(), description: textOrNull(v.description), achievedOn: dateOrNull(v.achievedOn) };
    const api = achievementsApi(positionId);
    const ok = await submit(errors, async () => {
      if (item) await api.update(item.id, body);
      else await api.create(body);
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
        <SelectField
          form={form}
          name="kind"
          label={t('achievements.kind')}
          value={v.kind}
          onChange={set('kind')}
          required
          options={ACHIEVEMENT_KINDS.map((kind) => ({ value: kind, label: t(`achievements.kind.${kind}`) }))}
        />
        <TextField form={form} name="achievedOn" type="date" label={t('achievements.date')} value={v.achievedOn} onChange={set('achievedOn')} error={fieldErrors.achievedOn} />
      </div>
      <TextField form={form} name="title" label={t('achievements.name')} value={v.title} onChange={set('title')} required maxLength={300} error={fieldErrors.title} />
      <TextAreaField form={form} name="description" label={t('achievements.description')} value={v.description} onChange={set('description')} maxLength={5000} rows={2} error={fieldErrors.description} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

function Achievements({ position, reload }: { readonly position: Position; readonly reload: () => void }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <div className="nested-section" data-id="achievements">
      <h3 className="nested-title">{t('achievements.title')}</h3>
      <EditableList<Achievement>
        name="achievement"
        nested
        items={position.achievements}
        keyOf={(a) => a.id}
        labelOf={(a) => a.title}
        addLabel={t('achievements.add')}
        emptyText={t('achievements.empty')}
        renderItem={(a) => (
          <p className="record-line">
            <span className="badge">{t(`achievements.kind.${a.kind}`)}</span> <b>{a.title}</b>
            {a.achievedOn ? <span className="record-meta"> · {formatDate(a.achievedOn, locale)}</span> : null}
            {a.description ? <span className="record-desc">{a.description}</span> : null}
          </p>
        )}
        renderForm={(a, done) => <AchievementForm positionId={position.id} item={a} done={done} saved={reload} />}
        onDelete={async (a) => {
          await achievementsApi(position.id).remove(a.id);
          reload();
        }}
      />
    </div>
  );
}

/** "03/2019 – 06/2022" or "03/2019 – now". */
export function PositionPeriod({ position }: { readonly position: Pick<Position, 'startDate' | 'endDate'> }): ReactNode {
  const { t, locale } = useI18n();
  return (
    <>
      {formatMonth(position.startDate, locale)} – {position.endDate ? formatMonth(position.endDate, locale) : t('common.present')}
    </>
  );
}

export function PositionsPage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(positionsApi.list);
  return (
    <CareerPage id="positions" title={t('positions.title')} lede={t('positions.lede')}>
      {loaded.state === 'ready' ? (
        <EditableList<Position>
          name="position"
          items={loaded.data}
          keyOf={(p) => p.id}
          labelOf={(p) => `${p.title}, ${p.company}`}
          addLabel={t('positions.add')}
          emptyText={t('positions.empty')}
          renderItem={(p) => (
            <>
              <h2 className="record-title">
                {p.title} <span className="record-sub">· {p.company}</span>
              </h2>
              <p className="record-meta">
                <PositionPeriod position={p} />
                {p.estimated ? <span className="badge badge-muted">{t('common.estimated')}</span> : null}
              </p>
              {p.description ? <p className="record-desc">{p.description}</p> : null}
              {p.leaveReason ? (
                <p className="record-desc">
                  <span className="record-label">{t('positions.leaveReason')}:</span> {p.leaveReason}
                </p>
              ) : null}
            </>
          )}
          renderForm={(p, done) => <PositionForm item={p} done={done} saved={reload} />}
          renderExtra={(p) => <Achievements position={p} reload={reload} />}
          onDelete={async (p) => {
            await positionsApi.remove(p.id);
            reload();
          }}
        />
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}

