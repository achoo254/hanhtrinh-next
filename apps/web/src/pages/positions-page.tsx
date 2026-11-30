/** /positions: jobs, each with its projects and achievements, added and changed in place. */
import type { ReactNode } from 'react';
import { positionsApi } from '../career/career-api';
import type { Position } from '../career/career-types';
import { formatMonth, isIsoDate } from '../career/format-date';
import { POSITION_TRANSLATED_FIELDS } from '../career/translations';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { CV_ITEM_FIELDS, CvItemFields, useCvItemDraft } from '../components/cv-item-fields';
import { EditableList } from '../components/editable-list';
import { CheckboxField, FormActions, TextAreaField, TextField } from '../components/form-fields';
import { TranslationFields, translationFieldNames, useTranslationDraft } from '../components/translation-fields';
import { dateOrNull, textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { Achievements } from './position-achievements';

const POSITION_FIELDS = ['company', 'title', 'startDate', 'endDate', 'description', 'industry', 'leaveReason', 'estimated', ...translationFieldNames(POSITION_TRANSLATED_FIELDS), ...CV_ITEM_FIELDS];

function PositionForm({ item, done, saved }: { readonly item: Position | null; readonly done: () => void; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'position-form';
  const [v, set] = useFormValues(() => ({
    company: item?.company ?? '',
    title: item?.title ?? '',
    startDate: item?.startDate ?? '',
    endDate: item?.endDate ?? '',
    description: item?.description ?? '',
    industry: item?.industry ?? '',
    leaveReason: item?.leaveReason ?? '',
    estimated: item?.estimated ?? false,
  }));
  const translations = useTranslationDraft(POSITION_TRANSLATED_FIELDS, item?.translations ?? null);
  const cvItem = useCvItemDraft(item);
  const { busy, formError, fieldErrors, submit } = useFormSubmit(POSITION_FIELDS);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = cvItem.titleMissing() ? { 'cvText.title': t('common.required') } : {};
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
      industry: textOrNull(v.industry),
      leaveReason: textOrNull(v.leaveReason),
      estimated: v.estimated,
      translations: translations.input(),
      ...cvItem.input(),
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
        <TextField
          form={form}
          name="industry"
          label={t('positions.industry')}
          hint={t('positions.industryHint')}
          value={v.industry}
          onChange={set('industry')}
          maxLength={80}
          error={fieldErrors.industry}
        />
      </div>
      <TextAreaField form={form} name="description" label={t('positions.description')} value={v.description} onChange={set('description')} maxLength={5000} error={fieldErrors.description} />
      <TextAreaField form={form} name="leaveReason" label={t('positions.leaveReason')} value={v.leaveReason} onChange={set('leaveReason')} maxLength={2000} rows={2} error={fieldErrors.leaveReason} />
      <CheckboxField form={form} name="estimated" label={t('common.estimated')} hint={t('common.estimatedHint')} checked={v.estimated} onChange={set('estimated')} />
      <TranslationFields
        form={form}
        state={translations}
        errors={fieldErrors}
        fields={[
          { field: 'title', label: t('positions.role'), maxLength: 200 },
          { field: 'description', label: t('positions.description'), maxLength: 5000, multiline: true },
        ]}
      />
      <CvItemFields form={form} state={cvItem} errors={fieldErrors} titleLabel={t('positions.role')} descriptionLabel={t('positions.description')} titleMax={200} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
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
                {p.industry ? <span className="record-sub"> · {p.industry}</span> : null}
              </h2>
              <p className="record-meta">
                <PositionPeriod position={p} />
                {p.cvShown ? <span className="badge">{t('cvItem.badge')}</span> : null}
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

