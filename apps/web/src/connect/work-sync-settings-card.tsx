/**
 * The card of the Connect AI page that sets how time is logged from Claude Code sessions: four whole numbers, each
 * with its default and range, and the folders whose sessions are never counted (one per line). A number equal to its
 * default is saved as "the default", so it follows later changes of it.
 */
import { useState, type ReactNode } from 'react';
import { errorMessage } from '../career/api-error-message';
import { useLoader } from '../career/use-loader';
import { LoadState } from '../components/career-page';
import { FormActions, TextAreaField, TextField } from '../components/form-fields';
import { useI18n } from '../i18n';
import { getWorkSync, saveWorkSync, WORK_SYNC_KEYS, type WorkSyncKey, type WorkSyncPatch, type WorkSyncView } from './work-sync-api';

type Drafts = Record<WorkSyncKey | 'skipFolders', string>;
const FORM = 'work-sync-form';

const draftsOf = (values: WorkSyncView['settings']): Drafts => ({
  idleGapMinutes: String(values.idleGapMinutes),
  settledAfterMinutes: String(values.settledAfterMinutes),
  scanDays: String(values.scanDays),
  minLogMinutes: String(values.minLogMinutes),
  skipFolders: values.skipFolders.join('\n'),
});

/** The folder lines: trimmed, without blanks. */
const folderLines = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);

function WorkSyncForm({ view }: { readonly view: WorkSyncView }): ReactNode {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(view.settings));
  const [errors, setErrors] = useState<Partial<Record<keyof Drafts, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setSaved(false);
    const found: Partial<Record<keyof Drafts, string>> = {};
    const patch: WorkSyncPatch = {};
    for (const key of WORK_SYNC_KEYS) {
      const [min, max] = view.limits[key];
      const value = Number(drafts[key].trim());
      if (drafts[key].trim() === '' || !Number.isInteger(value) || value < min || value > max) found[key] = t('workSync.range', { min, max });
      else patch[key] = value === view.defaults[key] ? null : value;
    }
    const folders = folderLines(drafts.skipFolders);
    const { max, textMax } = view.skipFolders;
    if (folders.length > max || folders.some((folder) => folder.length > textMax)) found.skipFolders = t('workSync.skipFolders.limit', { max, textMax });
    else patch.skipFolders = folders.length === 0 ? null : folders;
    setErrors(found);
    setFormError(Object.keys(found).length > 0 ? t('error.checkFields') : null);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const next = await saveWorkSync(patch);
      setDrafts(draftsOf(next.settings));
      setSaved(true);
    } catch (error) {
      setFormError(errorMessage(error, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="shell-card editor record-form"
      data-id={FORM}
      aria-labelledby="work-sync-title"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 className="card-title" id="work-sync-title">
        {t('workSync.title')}
      </h2>
      <p className="field-hint">{t('workSync.lede')}</p>
      <div className="form-grid">
        {WORK_SYNC_KEYS.map((key) => (
          <TextField
            key={key}
            form={FORM}
            name={key}
            type="number"
            min={view.limits[key][0]}
            max={view.limits[key][1]}
            label={t(`workSync.${key}`)}
            hint={`${t(`workSync.${key}.hint`)} ${t('workSync.default', { value: view.defaults[key], min: view.limits[key][0], max: view.limits[key][1] })}`}
            value={drafts[key]}
            onChange={(value) => setDrafts((current) => ({ ...current, [key]: value }))}
            required
            error={errors[key]}
          />
        ))}
        <TextAreaField
          form={FORM}
          name="skipFolders"
          label={t('workSync.skipFolders')}
          hint={t('workSync.skipFolders.hint')}
          value={drafts.skipFolders}
          onChange={(value) => setDrafts((current) => ({ ...current, skipFolders: value }))}
          rows={3}
          error={errors.skipFolders}
        />
      </div>
      {saved ? (
        <p className="notice" role="status" data-id="work-sync-saved">
          {t('common.saved')}
        </p>
      ) : null}
      <FormActions form={FORM} busy={busy} error={formError} />
      <div>
        <button
          type="button"
          className="shell-btn btn-secondary btn-small"
          onClick={() => {
            setDrafts(draftsOf(view.defaults));
            setErrors({});
            setSaved(false);
          }}
          data-id="work-sync-defaults"
        >
          {t('workSync.useDefaults')}
        </button>
      </div>
    </form>
  );
}

export function WorkSyncSettingsCard(): ReactNode {
  const { loaded, reload } = useLoader(getWorkSync);
  if (loaded.state !== 'ready') return <LoadState loaded={loaded} onRetry={reload} />;
  return <WorkSyncForm view={loaded.data} />;
}
