/**
 * The card of the Connect AI page that sets how time is logged from Claude Code sessions: four whole numbers, each
 * with its default and range. A value equal to its default is saved as "the default", so it follows later changes of it.
 */
import { useState, type ReactNode } from 'react';
import { errorMessage } from '../career/api-error-message';
import { useLoader } from '../career/use-loader';
import { LoadState } from '../components/career-page';
import { FormActions, TextField } from '../components/form-fields';
import { useI18n } from '../i18n';
import { getWorkSync, saveWorkSync, WORK_SYNC_KEYS, type WorkSyncKey, type WorkSyncView } from './work-sync-api';

type Drafts = Record<WorkSyncKey, string>;
const FORM = 'work-sync-form';

const draftsOf = (values: WorkSyncView['settings']): Drafts => ({
  idleGapMinutes: String(values.idleGapMinutes),
  settledAfterMinutes: String(values.settledAfterMinutes),
  scanDays: String(values.scanDays),
  minLogMinutes: String(values.minLogMinutes),
});

function WorkSyncForm({ view }: { readonly view: WorkSyncView }): ReactNode {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(view.settings));
  const [errors, setErrors] = useState<Partial<Record<WorkSyncKey, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setSaved(false);
    const found: Partial<Record<WorkSyncKey, string>> = {};
    const patch: Partial<Record<WorkSyncKey, number | null>> = {};
    for (const key of WORK_SYNC_KEYS) {
      const [min, max] = view.limits[key];
      const value = Number(drafts[key].trim());
      if (drafts[key].trim() === '' || !Number.isInteger(value) || value < min || value > max) found[key] = t('workSync.range', { min, max });
      else patch[key] = value === view.defaults[key] ? null : value;
    }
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
