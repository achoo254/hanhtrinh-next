/** /salary: the monthly salary at each change (joined, raise, promotion), optionally tied to one of the jobs. */
import { useCallback, type ReactNode } from 'react';
import { positionsApi, salaryChangesApi } from '../career/career-api';
import { SALARY_CHANGE_REASONS, type Position, type SalaryChange, type SalaryChangeReason } from '../career/career-types';
import { formatDate, isIsoDate } from '../career/format-date';
import { Money, MoneyToggle, TextWithAmounts } from '../career/money-visibility';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { CheckboxField, FormActions, MoneyField, SelectField, TextField } from '../components/form-fields';
import { textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { formatMoney, parseMoney } from '../money';

const FIELDS = ['effectiveOn', 'monthlySalary', 'reason', 'note', 'positionId', 'estimated'];

function SalaryForm({
  item,
  positions,
  done,
  saved,
}: {
  readonly item: SalaryChange | null;
  readonly positions: readonly Position[];
  readonly done: () => void;
  readonly saved: () => void;
}): ReactNode {
  const { t } = useI18n();
  const form = 'salary-form';
  const [v, set] = useFormValues(() => ({
    effectiveOn: item?.effectiveOn ?? '',
    monthlySalary: item?.monthlySalary == null ? '' : formatMoney(item.monthlySalary),
    reason: String(item?.reason ?? 'joined'),
    note: item?.note ?? '',
    positionId: item?.positionId ?? '',
    estimated: item?.estimated ?? false,
  }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(FIELDS);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.effectiveOn === '') errors.effectiveOn = t('common.required');
    else if (!isIsoDate(v.effectiveOn)) errors.effectiveOn = t('error.dateInvalid');
    const parsed = parseMoney(v.monthlySalary);
    // An unreadable amount shows blank: leaving it blank on edit keeps the stored value.
    const keepUnreadable = item?.unreadable === true && parsed.ok && parsed.value === null;
    if (!parsed.ok) errors.monthlySalary = t('money.invalid');
    else if (parsed.value === null && !keepUnreadable) errors.monthlySalary = t('common.required');
    const reason: SalaryChangeReason = SALARY_CHANGE_REASONS.find((r) => r === v.reason) ?? 'other';
    const body = {
      effectiveOn: v.effectiveOn,
      ...(parsed.ok && parsed.value !== null ? { monthlySalary: parsed.value } : {}),
      reason,
      // An unreadable note shows blank too: left blank, it is not sent, so what is stored stays.
      ...(item?.noteUnreadable === true && textOrNull(v.note) === null ? {} : { note: textOrNull(v.note) }),
      positionId: textOrNull(v.positionId),
      estimated: v.estimated,
    };
    const ok = await submit(errors, async () => {
      if (item) await salaryChangesApi.update(item.id, body);
      else await salaryChangesApi.create(body);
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
          {t('money.unreadableItem')}
        </p>
      ) : null}
      <div className="form-grid">
        <TextField form={form} name="effectiveOn" type="date" label={t('salary.date')} value={v.effectiveOn} onChange={set('effectiveOn')} required error={fieldErrors.effectiveOn} />
        <MoneyField form={form} name="monthlySalary" label={t('salary.amount')} hint={t('money.hint')} value={v.monthlySalary} onChange={set('monthlySalary')} required error={fieldErrors.monthlySalary} />
        <SelectField
          form={form}
          name="reason"
          label={t('salary.reason')}
          value={v.reason}
          onChange={set('reason')}
          required
          options={SALARY_CHANGE_REASONS.map((r) => ({ value: r, label: t(`salary.reason.${r}`) }))}
        />
        <SelectField
          form={form}
          name="positionId"
          label={t('salary.position')}
          value={v.positionId}
          onChange={set('positionId')}
          error={fieldErrors.positionId}
          options={[{ value: '', label: t('salary.noPosition') }, ...positions.map((p) => ({ value: p.id, label: `${p.title}, ${p.company}` }))]}
        />
      </div>
      {item?.noteUnreadable ? (
        <p className="notice notice-warning" role="status" data-id="salary-form-note-unreadable">
          {t('text.unreadableItem')}
        </p>
      ) : null}
      <TextField form={form} name="note" label={t('salary.note')} value={v.note} onChange={set('note')} maxLength={1000} hideAmounts error={fieldErrors.note} />
      <CheckboxField form={form} name="estimated" label={t('common.estimated')} hint={t('common.estimatedHint')} checked={v.estimated} onChange={set('estimated')} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

const loadSalaryPage = async (): Promise<{ readonly changes: SalaryChange[]; readonly positions: Position[] }> => {
  const [changes, positions] = await Promise.all([salaryChangesApi.list(), positionsApi.list()]);
  return { changes, positions };
};

export function SalaryPage(): ReactNode {
  const { t, locale } = useI18n();
  const { loaded, reload } = useLoader(loadSalaryPage);
  const positionName = useCallback(
    (id: string | null): string | null => {
      if (id === null || loaded.state !== 'ready') return null;
      const p = loaded.data.positions.find((x) => x.id === id);
      return p ? `${p.title}, ${p.company}` : null;
    },
    [loaded],
  );
  return (
    <CareerPage id="salary" title={t('salary.title')} lede={t('salary.lede')} actions={<MoneyToggle />}>
      {loaded.state === 'ready' ? (
        <EditableList<SalaryChange>
          name="salary"
          items={[...loaded.data.changes].reverse()}
          keyOf={(c) => c.id}
          labelOf={(c) => formatDate(c.effectiveOn, locale)}
          addLabel={t('salary.add')}
          emptyText={t('salary.empty')}
          renderItem={(c) => (
            <>
              <h2 className="record-title">
                <Money value={c.monthlySalary} unreadable={c.unreadable} />
                {c.estimated ? <span className="badge badge-muted">{t('common.estimated')}</span> : null}
              </h2>
              <p className="record-meta">
                {formatDate(c.effectiveOn, locale)} · {t(`salary.reason.${c.reason}`)}
                {positionName(c.positionId) ? ` · ${positionName(c.positionId) ?? ''}` : null}
              </p>
              {c.noteUnreadable ? (
                <p className="notice notice-warning" data-id="salary-note-unreadable">
                  {t('salary.noteUnreadable')}
                </p>
              ) : null}
              {c.note ? (
                <p className="record-desc">
                  <TextWithAmounts text={c.note} />
                </p>
              ) : null}
            </>
          )}
          renderForm={(c, done) => <SalaryForm item={c} positions={loaded.data.positions} done={done} saved={reload} />}
          onDelete={async (c) => {
            await salaryChangesApi.remove(c.id);
            reload();
          }}
        />
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
