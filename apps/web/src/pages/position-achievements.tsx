/** The projects and achievements of one job on /positions, added and changed in place under it. */
import type { ReactNode } from 'react';
import { achievementsApi } from '../career/career-api';
import { ACHIEVEMENT_KINDS, type Achievement, type AchievementKind, type Position } from '../career/career-types';
import { formatDate, isIsoDate } from '../career/format-date';
import { CV_ITEM_FIELDS, CvItemFields, useCvItemDraft } from '../components/cv-item-fields';
import { EditableList } from '../components/editable-list';
import { ACHIEVEMENT_TRANSLATED_FIELDS } from '../career/translations';
import { FormActions, SelectField, TextAreaField, TextField } from '../components/form-fields';
import { TranslationFields, translationFieldNames, useTranslationDraft } from '../components/translation-fields';
import { dateOrNull, textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';

const ACHIEVEMENT_FIELDS = ['kind', 'title', 'description', 'achievedOn', ...translationFieldNames(ACHIEVEMENT_TRANSLATED_FIELDS), ...CV_ITEM_FIELDS];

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
  const translations = useTranslationDraft(ACHIEVEMENT_TRANSLATED_FIELDS, item?.translations ?? null);
  const cvItem = useCvItemDraft(item);
  const { busy, formError, fieldErrors, submit } = useFormSubmit(ACHIEVEMENT_FIELDS);

  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = cvItem.titleMissing() ? { 'cvText.title': t('common.required') } : {};
    if (v.title.trim() === '') errors.title = t('common.required');
    if (v.achievedOn !== '' && !isIsoDate(v.achievedOn)) errors.achievedOn = t('error.dateInvalid');
    const kind: AchievementKind = ACHIEVEMENT_KINDS.find((k) => k === v.kind) ?? 'project';
    const body = { kind, title: v.title.trim(), description: textOrNull(v.description), achievedOn: dateOrNull(v.achievedOn), translations: translations.input(), ...cvItem.input() };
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
      <TranslationFields
        form={form}
        state={translations}
        errors={fieldErrors}
        fields={[
          { field: 'title', label: t('achievements.name'), maxLength: 300 },
          { field: 'description', label: t('achievements.description'), maxLength: 5000, multiline: true },
        ]}
      />
      <CvItemFields
        form={form}
        state={cvItem}
        errors={fieldErrors}
        titleLabel={t('achievements.name')}
        descriptionLabel={t('achievements.description')}
        titleMax={300}
      />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </form>
  );
}

export function Achievements({ position, reload }: { readonly position: Position; readonly reload: () => void }): ReactNode {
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
            {a.cvShown ? <span className="badge">{t('cvItem.badge')}</span> : null}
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
