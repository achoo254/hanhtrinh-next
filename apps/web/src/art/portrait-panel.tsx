/**
 * The "AI pictures" section of /profile (`#art`): who draws the pictures (the owner's PC, or the person's own AI key,
 * see ai-key-panel.tsx), upload or delete the portrait the pictures are drawn from, choose to keep it after drawing,
 * and see the PC quota used. The portrait itself is never shown back: only the server and the
 * drawing machine read it.
 */
import { useId, useState, type ReactNode } from 'react';
import { formatDate } from '../career/format-date';
import { useLoader } from '../career/use-loader';
import { LoadState } from '../components/career-page';
import { CheckboxField } from '../components/form-fields';
import { useI18n } from '../i18n';
import { AiKeyPanel } from './ai-key-panel';
import { getArt, PORTRAIT_MAX_BYTES, PORTRAIT_TYPES, removePortrait, setKeepPortrait, uploadPortrait, type ArtOverview } from './art-api';
import { artErrorMessage, saigonDate } from './art-error-message';

function PortraitControls({ art, changed }: { readonly art: ArtOverview; readonly changed: () => void }): ReactNode {
  const { t, locale } = useI18n();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const run = async (action: () => Promise<void>, done: string | null): Promise<void> => {
    setBusy(true);
    setNote(null);
    setFailure(null);
    try {
      await action();
      setNote(done);
      changed();
    } catch (error) {
      setFailure(artErrorMessage(error, t, locale));
    } finally {
      setBusy(false);
    }
  };

  const onFile = (file: File | undefined): void => {
    if (!file) return;
    if (!PORTRAIT_TYPES.some((type) => type === file.type)) {
      setFailure(t('art.portrait.wrongType'));
      return;
    }
    if (file.size > PORTRAIT_MAX_BYTES) {
      setFailure(t('art.portrait.tooLarge'));
      return;
    }
    setNote(t('art.portrait.uploading'));
    void run(() => uploadPortrait(file), t('art.portrait.uploaded'));
  };

  const { portrait, quota } = art;
  return (
    <div className="shell-card editor art-panel" data-id="art-panel">
      <p data-id="art-portrait-state">
        {portrait.present && portrait.uploadedAt ? t('art.portrait.present', { date: formatDate(saigonDate(portrait.uploadedAt), locale) }) : t('art.portrait.missing')}
        {art.hasReference ? ` ${t('art.portrait.reference')}` : ''}
      </p>
      <div className="field">
        <label className="shell-btn btn-secondary art-upload" htmlFor={inputId} aria-disabled={busy}>
          {t('art.portrait.choose')}
        </label>
        <input
          id={inputId}
          className="art-file-input"
          type="file"
          accept={PORTRAIT_TYPES.join(',')}
          disabled={busy}
          onChange={(event) => {
            onFile(event.target.files?.[0]);
            event.target.value = '';
          }}
          aria-describedby={`${inputId}-hint`}
          data-id="art-portrait-input"
        />
        <p className="field-hint" id={`${inputId}-hint`}>
          {t('art.portrait.hint')}
        </p>
      </div>
      <CheckboxField
        form="art"
        name="keep"
        label={t('art.portrait.keep')}
        hint={t('art.portrait.keepHint')}
        checked={portrait.keep}
        onChange={(keep) => void run(() => setKeepPortrait(keep), null)}
      />
      {portrait.present || art.hasReference ? (
        <button
          type="button"
          className="shell-btn btn-secondary"
          disabled={busy}
          data-id="art-portrait-remove"
          onClick={() => {
            if (window.confirm(t('art.portrait.removeConfirm'))) void run(removePortrait, null);
          }}
        >
          {t('art.portrait.remove')}
        </button>
      ) : null}
      {art.engine === 'pc' ? (
        <p className="muted" data-id="art-quota">
          {t('art.quota', { used: quota.imagesThisMonth, limit: quota.imageLimit, clipsUsed: quota.clipsThisYear, clipLimit: quota.clipLimit })}
        </p>
      ) : null}
      {note ? (
        <p className="notice" role="status" data-id="art-note">
          {note}
        </p>
      ) : null}
      {failure ? (
        <p className="form-error" role="alert" data-id="art-error">
          {failure}
        </p>
      ) : null}
    </div>
  );
}

export function PortraitPanel(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(getArt);
  return (
    <section className="art-section" id="art" aria-labelledby="art-title" data-id="art-section">
      <h2 className="section-title" id="art-title">
        {t('art.title')}
      </h2>
      <p className="page-lede">{t('art.lede')}</p>
      {loaded.state === 'ready' ? (
        <>
          <AiKeyPanel art={loaded.data} changed={reload} />
          <PortraitControls art={loaded.data} changed={reload} />
        </>
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </section>
  );
}
