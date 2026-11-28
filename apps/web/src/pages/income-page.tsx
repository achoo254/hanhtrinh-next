/**
 * /income: one row per year with gross, net, bonus and side income, each actual and target. A new year is added with
 * the create-only PUT and sends only the amounts typed; a year already recorded (known here, or found by the server)
 * is never merged into: the form says so and offers to edit that year. An edit sends only what changed, so an amount
 * the server could not decrypt (shown blank) is kept unless the person types a new one.
 */
import { useState, type ReactNode } from 'react';
import { ApiError } from '../api';
import { createIncomeYear, listIncomeYears, putIncomeYear, removeIncomeYear, type IncomeYearInput } from '../career/career-api';
import { INCOME_AMOUNT_KEYS, YEAR_MAX, YEAR_MIN, type IncomeAmountKey, type IncomeYear } from '../career/career-types';
import { Money, MoneyToggle } from '../career/money-visibility';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { CheckboxField, FormActions, MoneyField, TextField } from '../components/form-fields';
import { useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n, type MessageKey } from '../i18n';
import { formatMoney, parseMoney } from '../money';

const KINDS = ['gross', 'net', 'bonus', 'side'] as const;
type Kind = (typeof KINDS)[number];
const COLUMNS = ['Actual', 'Target'] as const;
const amountKey = (kind: Kind, column: (typeof COLUMNS)[number]): IncomeAmountKey => `${kind}${column}`;
const KIND_LABEL: Readonly<Record<Kind, MessageKey>> = { gross: 'income.gross', net: 'income.net', bonus: 'income.bonus', side: 'income.side' };
const COLUMN_LABEL: Readonly<Record<(typeof COLUMNS)[number], MessageKey>> = { Actual: 'income.actual', Target: 'income.target' };


type IncomeValues = { year: string; estimated: boolean } & Record<IncomeAmountKey, string>;

function IncomeForm({
  item,
  existingYears,
  done,
  saved,
  edit,
}: {
  readonly item: IncomeYear | null;
  readonly existingYears: readonly number[];
  readonly done: () => void;
  readonly saved: () => void;
  /** Opens the form of a year already recorded. */
  readonly edit: (year: number) => void;
}): ReactNode {
  const { t } = useI18n();
  const form = 'income-form';
  /** A year the person tried to add that is already recorded: offered for editing instead. */
  const [existing, setExisting] = useState<number | null>(null);
  const [v, set] = useFormValues<IncomeValues>(() => {
    const m = (key: IncomeAmountKey): string => {
      const value = item ? item[key] : null;
      return value === null ? '' : formatMoney(value);
    };
    return {
      year: item ? String(item.year) : String(new Date().getFullYear()),
      estimated: item?.estimated ?? false,
      grossActual: m('grossActual'),
      grossTarget: m('grossTarget'),
      netActual: m('netActual'),
      netTarget: m('netTarget'),
      bonusActual: m('bonusActual'),
      bonusTarget: m('bonusTarget'),
      sideActual: m('sideActual'),
      sideTarget: m('sideTarget'),
    };
  });
  const { busy, formError, fieldErrors, submit } = useFormSubmit([...INCOME_AMOUNT_KEYS, 'estimated']);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    const year = Number(v.year);
    setExisting(null);
    if (!item) {
      if (!/^\d{4}$/.test(v.year.trim()) || year < YEAR_MIN || year > YEAR_MAX) errors.year = t('income.yearInvalid');
      else if (existingYears.includes(year)) {
        errors.year = t('income.yearExists');
        setExisting(year);
      }
    }
    const body: { -readonly [K in keyof IncomeYearInput]: IncomeYearInput[K] } = {};
    for (const key of INCOME_AMOUNT_KEYS) {
      const parsed = parseMoney(v[key]);
      if (!parsed.ok) {
        errors[key] = t('money.invalid');
        continue;
      }
      const before = item ? item[key] : null;
      if (parsed.value !== before) body[key] = parsed.value;
    }
    if (!item || v.estimated !== item.estimated) body.estimated = v.estimated;
    const ok = await submit(errors, async () => {
      if (item) {
        await putIncomeYear(item.year, body);
        return;
      }
      try {
        await createIncomeYear(year, body);
      } catch (error) {
        // Recorded meanwhile (another tab, an AI): reload so the year shows, and offer to edit it.
        if (error instanceof ApiError && error.code === 'year-exists') {
          setExisting(year);
          saved();
        }
        throw error;
      }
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
      {item ? (
        <h2 className="record-title">{t('dash.thisYear', { year: item.year })}</h2>
      ) : (
        <div className="form-grid">
          <TextField form={form} name="year" type="number" min={YEAR_MIN} max={YEAR_MAX} label={t('income.year')} value={v.year} onChange={set('year')} required error={fieldErrors.year} />
        </div>
      )}
      {item?.unreadable ? (
        <p className="notice notice-warning" role="status" data-id="income-unreadable-notice">
          {t('money.unreadableItem')}
        </p>
      ) : null}
      <p className="field-hint" data-id="income-form-hint">
        {t('money.hint')}
      </p>
      {KINDS.map((kind) => (
        <fieldset className="money-pair" key={kind}>
          <legend className="field-label">{t(KIND_LABEL[kind])}</legend>
          <div className="form-grid">
            {COLUMNS.map((column) => {
              const key = amountKey(kind, column);
              return (
                <MoneyField
                  key={key}
                  form={form}
                  name={key}
                  label={t(COLUMN_LABEL[column])}
                  value={v[key]}
                  onChange={set(key)}
                  error={fieldErrors[key]}
                />
              );
            })}
          </div>
        </fieldset>
      ))}
      <CheckboxField form={form} name="estimated" label={t('common.estimated')} hint={t('common.estimatedHint')} checked={v.estimated} onChange={set('estimated')} />
      {existing !== null ? (
        <p className="form-buttons" data-id="income-form-existing">
          <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => edit(existing)} data-id="income-form-edit-existing">
            {t('income.editExisting', { year: existing })}
          </button>
        </p>
      ) : null}
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

function IncomeSummary({ item }: { readonly item: IncomeYear }): ReactNode {
  const { t } = useI18n();
  return (
    <>
      <h2 className="record-title">
        {item.year}
        {item.estimated ? <span className="badge badge-muted">{t('common.estimated')}</span> : null}
      </h2>
      {item.unreadable ? (
        <p className="notice notice-warning" role="status" data-id="income-unreadable">
          {t('money.unreadableItem')}
        </p>
      ) : null}
      <table className="amount-table">
        <thead>
          <tr>
            <td />
            <th scope="col">{t('income.actual')}</th>
            <th scope="col">{t('income.target')}</th>
          </tr>
        </thead>
        <tbody>
          {KINDS.map((kind) => (
            <tr key={kind}>
              <th scope="row">{t(KIND_LABEL[kind])}</th>
              {COLUMNS.map((column) => {
                const key = amountKey(kind, column);
                return (
                  <td key={key} data-id={`income-${item.year}-${key}`}>
                    <Money value={item[key]} unreadable={item.unreadable} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function IncomePage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(listIncomeYears);
  return (
    <CareerPage id="income" title={t('income.title')} lede={t('income.lede')} actions={<MoneyToggle />}>
      {loaded.state === 'ready' ? (
        <EditableList<IncomeYear>
          name="income"
          items={[...loaded.data].sort((a, b) => b.year - a.year)}
          keyOf={(y) => String(y.year)}
          labelOf={(y) => t('income.yearLabel', { year: y.year })}
          addLabel={t('income.add')}
          emptyText={t('income.empty')}
          renderItem={(y) => <IncomeSummary item={y} />}
          renderForm={(y, done, edit) => (
            <IncomeForm item={y} existingYears={loaded.data.map((x) => x.year)} done={done} saved={reload} edit={(year) => edit(String(year))} />
          )}
          onDelete={async (y) => {
            await removeIncomeYear(y.year);
            reload();
          }}
        />
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
