/**
 * Add or change a goal: horizon, target year, title, description, and the criterion of the chosen kind (an income
 * threshold, a position title, a skill and level, or nothing for a goal measured by its milestones). A new goal
 * starts at the horizon of the section it was added from, its target year that many years ahead.
 */
import type { ReactNode } from 'react';
import { SKILL_LEVELS, YEAR_MAX, YEAR_MIN } from '../career/career-types';
import { FormActions, MoneyField, SelectField, TextAreaField, TextField } from '../components/form-fields';
import { textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { formatMoney, parseMoney } from '../money';
import { createGoal, updateGoal, type GoalInput } from './roadmap-api';
import { GOAL_HORIZONS, GOAL_INCOME_FIELDS, GOAL_KINDS, type Goal, type GoalHorizon } from './roadmap-types';

const FIELDS = ['horizon', 'targetYear', 'title', 'description', 'kind', 'incomeField', 'incomeThreshold', 'positionTitle', 'skillName', 'skillLevel'];

/** The body of a save: the common fields, then only the chosen kind's criterion (an unreadable threshold left blank is kept). */
function criterionBody(v: { kind: string; incomeField: string; positionTitle: string; skillName: string; skillLevel: string }, threshold: number | null): GoalInput {
  switch (v.kind) {
    case 'income':
      // No threshold: an unreadable one kept as it is, so the stored criterion is left untouched.
      return threshold === null ? {} : { kind: 'income', incomeField: GOAL_INCOME_FIELDS.find((f) => f === v.incomeField) ?? 'net', incomeThreshold: threshold };
    case 'position':
      return { kind: 'position', positionTitle: v.positionTitle.trim() };
    case 'skill':
      return { kind: 'skill', skillName: v.skillName.trim(), skillLevel: Number(v.skillLevel) };
    default:
      return { kind: 'other' };
  }
}

export function GoalForm({
  item,
  horizon,
  currentYear,
  done,
  saved,
}: {
  readonly item: Goal | null;
  readonly horizon: GoalHorizon;
  readonly currentYear: number;
  readonly done: () => void;
  readonly saved: () => void;
}): ReactNode {
  const { t } = useI18n();
  const form = 'goal-form';
  const [v, set] = useFormValues(() => ({
    horizon: String(item?.horizon ?? horizon),
    targetYear: String(item?.targetYear ?? currentYear + horizon - 1),
    title: item?.title ?? '',
    description: item?.description ?? '',
    kind: item?.kind ?? 'income',
    incomeField: item?.incomeField ?? 'net',
    incomeThreshold: item?.incomeThreshold == null ? '' : formatMoney(item.incomeThreshold),
    positionTitle: item?.positionTitle ?? '',
    skillName: item?.skillName ?? '',
    skillLevel: String(item?.skillLevel ?? 4),
  }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(FIELDS);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.title.trim() === '') errors.title = t('common.required');
    const year = Number(v.targetYear);
    if (!Number.isInteger(year) || year < YEAR_MIN || year > YEAR_MAX) errors.targetYear = t('income.yearInvalid');
    const parsed = parseMoney(v.incomeThreshold);
    let threshold: number | null = null;
    if (v.kind === 'income') {
      // An unreadable threshold shows blank: leaving it blank on edit keeps the stored value.
      const keepUnreadable = item?.kind === 'income' && item.unreadable && parsed.ok && parsed.value === null;
      if (!parsed.ok || parsed.value === 0) errors.incomeThreshold = t('money.invalid');
      else if (parsed.value === null && !keepUnreadable) errors.incomeThreshold = t('common.required');
      else threshold = parsed.value;
    }
    if (v.kind === 'position' && v.positionTitle.trim() === '') errors.positionTitle = t('common.required');
    if (v.kind === 'skill' && v.skillName.trim() === '') errors.skillName = t('common.required');
    const body: GoalInput = {
      horizon: GOAL_HORIZONS.find((h) => String(h) === v.horizon) ?? horizon,
      targetYear: year,
      title: v.title.trim(),
      description: textOrNull(v.description),
      ...criterionBody(v, threshold),
    };
    const ok = await submit(errors, async () => {
      if (item) await updateGoal(item.id, body);
      else await createGoal(body);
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
          {t('roadmap.form.unreadable')}
        </p>
      ) : null}
      <TextField form={form} name="title" label={t('roadmap.form.title')} value={v.title} onChange={set('title')} required maxLength={200} error={fieldErrors.title} />
      <div className="form-grid">
        <SelectField
          form={form}
          name="horizon"
          label={t('roadmap.form.horizon')}
          value={v.horizon}
          onChange={set('horizon')}
          required
          error={fieldErrors.horizon}
          options={GOAL_HORIZONS.map((h) => ({ value: String(h), label: t(`roadmap.form.horizonValue.${h}`) }))}
        />
        <TextField
          form={form}
          name="targetYear"
          type="number"
          min={YEAR_MIN}
          max={YEAR_MAX}
          label={t('roadmap.form.targetYear')}
          value={v.targetYear}
          onChange={set('targetYear')}
          required
          error={fieldErrors.targetYear}
        />
        <SelectField
          form={form}
          name="kind"
          label={t('roadmap.form.kind')}
          value={v.kind}
          onChange={(value) => set('kind')(GOAL_KINDS.find((k) => k === value) ?? 'other')}
          required
          error={fieldErrors.kind}
          options={GOAL_KINDS.map((k) => ({ value: k, label: t(`roadmap.kind.${k}`) }))}
        />
      </div>
      {v.kind === 'income' ? (
        <div className="form-grid">
          <SelectField
            form={form}
            name="incomeField"
            label={t('roadmap.form.incomeField')}
            value={v.incomeField}
            onChange={(value) => set('incomeField')(GOAL_INCOME_FIELDS.find((f) => f === value) ?? 'net')}
            required
            options={GOAL_INCOME_FIELDS.map((f) => ({ value: f, label: t(`roadmap.incomeField.${f}`) }))}
          />
          <MoneyField
            form={form}
            name="incomeThreshold"
            label={t('roadmap.form.incomeThreshold')}
            hint={t('money.hint')}
            value={v.incomeThreshold}
            onChange={set('incomeThreshold')}
            required
            error={fieldErrors.incomeThreshold}
          />
        </div>
      ) : null}
      {v.kind === 'position' ? (
        <TextField
          form={form}
          name="positionTitle"
          label={t('roadmap.form.positionTitle')}
          hint={t('roadmap.form.positionHint')}
          value={v.positionTitle}
          onChange={set('positionTitle')}
          required
          maxLength={200}
          error={fieldErrors.positionTitle}
        />
      ) : null}
      {v.kind === 'skill' ? (
        <div className="form-grid">
          <TextField form={form} name="skillName" label={t('roadmap.form.skillName')} value={v.skillName} onChange={set('skillName')} required maxLength={100} error={fieldErrors.skillName} />
          <SelectField
            form={form}
            name="skillLevel"
            label={t('roadmap.form.skillLevel')}
            value={v.skillLevel}
            onChange={set('skillLevel')}
            required
            error={fieldErrors.skillLevel}
            options={SKILL_LEVELS.map((level) => ({ value: String(level), label: t('skills.levelValue', { level, name: t(`skills.level.${level}`) }) }))}
          />
        </div>
      ) : null}
      {v.kind === 'other' ? <p className="field-hint">{t('roadmap.form.otherHint')}</p> : null}
      <TextAreaField form={form} name="description" label={t('roadmap.form.description')} value={v.description} onChange={set('description')} maxLength={2000} rows={2} error={fieldErrors.description} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}
