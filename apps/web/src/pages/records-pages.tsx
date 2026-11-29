/** /skills, /certifications and /journal: plain records, no money in them. */
import type { ReactNode } from 'react';
import { certificationsApi, journalApi, skillsApi } from '../career/career-api';
import { SKILL_LEVELS, YEAR_MAX, YEAR_MIN, type Certification, type JournalEntry, type Skill } from '../career/career-types';
import { formatDate, isIsoDate, todayIso } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { FormActions, SelectField, TextAreaField, TextField } from '../components/form-fields';
import { dateOrNull, textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n, type MessageKey } from '../i18n';

const levelName = (level: number): MessageKey => `skills.level.${SKILL_LEVELS.find((l) => l === level) ?? 1}`;

function FormShell({ form, onSubmit, children }: { readonly form: string; readonly onSubmit: () => Promise<void>; readonly children: ReactNode }): ReactNode {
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
      {children}
    </form>
  );
}

// Skills ---------------------------------------------------------------------------------------------------------------

function SkillForm({ item, done, saved }: { readonly item: Skill | null; readonly done: () => void; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'skill-form';
  const [v, set] = useFormValues(() => ({ name: item?.name ?? '', startedYear: item?.startedYear == null ? '' : String(item.startedYear), level: String(item?.level ?? 3) }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['name', 'startedYear', 'level']);
  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.name.trim() === '') errors.name = t('common.required');
    const year = v.startedYear.trim() === '' ? null : Number(v.startedYear);
    if (year !== null && (!Number.isInteger(year) || year < YEAR_MIN || year > YEAR_MAX)) errors.startedYear = t('income.yearInvalid');
    const body = { name: v.name.trim(), startedYear: year, level: Number(v.level) };
    const ok = await submit(errors, async () => {
      if (item) await skillsApi.update(item.id, body);
      else await skillsApi.create(body);
    });
    if (ok) {
      saved();
      done();
    }
  };
  return (
    <FormShell form={form} onSubmit={onSubmit}>
      <div className="form-grid">
        <TextField form={form} name="name" label={t('skills.name')} value={v.name} onChange={set('name')} required maxLength={100} error={fieldErrors.name} />
        <TextField form={form} name="startedYear" type="number" min={YEAR_MIN} max={YEAR_MAX} label={t('skills.started')} value={v.startedYear} onChange={set('startedYear')} error={fieldErrors.startedYear} />
        <SelectField
          form={form}
          name="level"
          label={t('skills.level')}
          value={v.level}
          onChange={set('level')}
          required
          error={fieldErrors.level}
          options={SKILL_LEVELS.map((level) => ({ value: String(level), label: t('skills.levelValue', { level, name: t(levelName(level)) }) }))}
        />
      </div>
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </FormShell>
  );
}

/** Five dots, the first `level` filled; the text says the level for everyone. */
export function LevelMeter({ level }: { readonly level: number }): ReactNode {
  const { t } = useI18n();
  return (
    <span className="level">
      <span className="level-dots" aria-hidden="true">
        {SKILL_LEVELS.map((l) => (
          <span key={l} className={l <= level ? 'level-dot level-dot-on' : 'level-dot'} />
        ))}
      </span>
      <span className="record-meta">{t('skills.levelValue', { level, name: t(levelName(level)) })}</span>
    </span>
  );
}

export function SkillsPage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(skillsApi.list);
  return (
    <CareerPage id="skills" title={t('skills.title')} lede={t('skills.lede')}>
      {loaded.state === 'ready' ? (
        <EditableList<Skill>
          name="skill"
          items={loaded.data}
          keyOf={(s) => s.id}
          labelOf={(s) => s.name}
          addLabel={t('skills.add')}
          emptyText={t('skills.empty')}
          renderItem={(s) => (
            <>
              <h2 className="record-title">
                {s.name}
                {s.startedYear !== null ? <span className="record-sub"> · {t('skills.since', { year: s.startedYear })}</span> : null}
              </h2>
              <LevelMeter level={s.level} />
            </>
          )}
          renderForm={(s, done) => <SkillForm item={s} done={done} saved={reload} />}
          onDelete={async (s) => {
            await skillsApi.remove(s.id);
            reload();
          }}
        />
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}

// Certifications -------------------------------------------------------------------------------------------------------

function CertificationForm({ item, done, saved }: { readonly item: Certification | null; readonly done: () => void; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'certification-form';
  const [v, set] = useFormValues(() => ({ name: item?.name ?? '', issuer: item?.issuer ?? '', issuedOn: item?.issuedOn ?? '' }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['name', 'issuer', 'issuedOn']);
  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.name.trim() === '') errors.name = t('common.required');
    if (v.issuedOn !== '' && !isIsoDate(v.issuedOn)) errors.issuedOn = t('error.dateInvalid');
    const body = { name: v.name.trim(), issuer: textOrNull(v.issuer), issuedOn: dateOrNull(v.issuedOn) };
    const ok = await submit(errors, async () => {
      if (item) await certificationsApi.update(item.id, body);
      else await certificationsApi.create(body);
    });
    if (ok) {
      saved();
      done();
    }
  };
  return (
    <FormShell form={form} onSubmit={onSubmit}>
      <div className="form-grid">
        <TextField form={form} name="name" label={t('certs.name')} value={v.name} onChange={set('name')} required maxLength={200} error={fieldErrors.name} />
        <TextField form={form} name="issuer" label={t('certs.issuer')} value={v.issuer} onChange={set('issuer')} maxLength={200} error={fieldErrors.issuer} />
        <TextField form={form} name="issuedOn" type="date" label={t('certs.issuedOn')} value={v.issuedOn} onChange={set('issuedOn')} error={fieldErrors.issuedOn} />
      </div>
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </FormShell>
  );
}

export function CertificationsPage(): ReactNode {
  const { t, locale } = useI18n();
  const { loaded, reload } = useLoader(certificationsApi.list);
  return (
    <CareerPage id="certifications" title={t('certs.title')} lede={t('certs.lede')}>
      {loaded.state === 'ready' ? (
        <EditableList<Certification>
          name="certification"
          items={loaded.data}
          keyOf={(c) => c.id}
          labelOf={(c) => c.name}
          addLabel={t('certs.add')}
          emptyText={t('certs.empty')}
          renderItem={(c) => (
            <>
              <h2 className="record-title">{c.name}</h2>
              {c.issuer || c.issuedOn ? <p className="record-meta">{[c.issuer, c.issuedOn ? formatDate(c.issuedOn, locale) : null].filter(Boolean).join(' · ')}</p> : null}
            </>
          )}
          renderForm={(c, done) => <CertificationForm item={c} done={done} saved={reload} />}
          onDelete={async (c) => {
            await certificationsApi.remove(c.id);
            reload();
          }}
        />
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}

// Journal --------------------------------------------------------------------------------------------------------------

/** "dự án, bài học" → ["dự án", "bài học"]: trimmed, blanks and repeats dropped. */
export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,，、]/)
        .map((tag) => tag.trim())
        .filter((tag) => tag !== ''),
    ),
  ];
}

function JournalForm({ item, done, saved }: { readonly item: JournalEntry | null; readonly done: () => void; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'journal-form';
  const [v, set] = useFormValues(() => ({
    happenedOn: item?.happenedOn ?? todayIso(),
    content: item?.content ?? '',
    tags: item?.tags.join(', ') ?? '',
  }));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['happenedOn', 'content', 'tags']);
  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.happenedOn === '') errors.happenedOn = t('common.required');
    else if (!isIsoDate(v.happenedOn)) errors.happenedOn = t('error.dateInvalid');
    if (v.content.trim() === '') errors.content = t('common.required');
    const tags = parseTags(v.tags);
    if (tags.length > 20 || tags.some((tag) => tag.length > 40)) errors.tags = t('error.fieldInvalid');
    const body = { happenedOn: v.happenedOn, content: v.content.trim(), tags };
    const ok = await submit(errors, async () => {
      if (item) await journalApi.update(item.id, body);
      else await journalApi.create(body);
    });
    if (ok) {
      saved();
      done();
    }
  };
  return (
    <FormShell form={form} onSubmit={onSubmit}>
      <div className="form-grid">
        <TextField form={form} name="happenedOn" type="date" label={t('journal.date')} value={v.happenedOn} onChange={set('happenedOn')} required error={fieldErrors.happenedOn} />
        <TextField form={form} name="tags" label={t('journal.tags')} hint={t('journal.tagsHint')} value={v.tags} onChange={set('tags')} error={fieldErrors.tags} />
      </div>
      <TextAreaField form={form} name="content" label={t('journal.content')} value={v.content} onChange={set('content')} required maxLength={5000} rows={4} error={fieldErrors.content} />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </FormShell>
  );
}

export function JournalPage(): ReactNode {
  const { t, locale } = useI18n();
  const { loaded, reload } = useLoader(journalApi.list);
  return (
    <CareerPage id="journal" title={t('journal.title')} lede={t('journal.lede')}>
      {loaded.state === 'ready' ? (
        <EditableList<JournalEntry>
          name="journal"
          items={loaded.data}
          keyOf={(j) => j.id}
          labelOf={(j) => formatDate(j.happenedOn, locale)}
          addLabel={t('journal.add')}
          emptyText={t('journal.empty')}
          renderItem={(j) => (
            <>
              <p className="record-meta">{formatDate(j.happenedOn, locale)}</p>
              <p className="record-desc journal-content">{j.content}</p>
              {j.tags.length > 0 ? (
                <ul className="tags" aria-label={t('journal.tags')}>
                  {j.tags.map((tag) => (
                    <li key={tag} className="badge badge-muted">
                      {tag}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
          renderForm={(j, done) => <JournalForm item={j} done={done} saved={reload} />}
          onDelete={async (j) => {
            await journalApi.remove(j.id);
            reload();
          }}
        />
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
