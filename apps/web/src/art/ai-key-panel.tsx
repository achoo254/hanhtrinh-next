/**
 * Who draws the person's pictures, in the "AI pictures" section of /profile: for the accounts the owner's PC draws
 * for, a line saying so; for everyone else, their own OpenAI or Gemini API key (add, change, delete), with the cost
 * stated plainly. The key is typed only here, never shown back: the server answers with its last four characters.
 */
import { useState, type ReactNode } from 'react';
import { formatDate } from '../career/format-date';
import { FormActions, SelectField, TextField } from '../components/form-fields';
import { useI18n } from '../i18n';
import { AI_PROVIDERS, deleteAiKey, saveAiKey, type AiProvider, type ArtOverview } from './art-api';
import { artErrorMessage, saigonDate } from './art-error-message';

const PROVIDER_NAMES: Readonly<Record<AiProvider, string>> = { openai: 'OpenAI', gemini: 'Google Gemini' };

export function AiKeyPanel({ art, changed }: { readonly art: ArtOverview; readonly changed: () => void }): ReactNode {
  const { t, locale } = useI18n();
  const form = 'art-key-form';
  const [provider, setProvider] = useState<AiProvider>(art.aiKey?.provider ?? 'openai');
  const [key, setKey] = useState('');
  const [editing, setEditing] = useState(art.aiKey === null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  if (art.engine === 'pc') {
    return (
      <p className="notice" data-id="art-engine-pc">
        {t('art.engine.pc')}
      </p>
    );
  }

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

  const onSave = (): void => {
    const typed = key.trim();
    if (typed === '') {
      setFailure(t('art.key.empty'));
      return;
    }
    void run(async () => {
      await saveAiKey(provider, typed);
      setKey('');
      setEditing(false);
    }, t('art.key.saved'));
  };

  return (
    <div className="shell-card editor art-panel" data-id="art-key-panel">
      <h3 className="record-title">{t('art.key.title')}</h3>
      <p className="muted" data-id="art-key-cost">
        {t('art.key.explain')}
      </p>
      <p data-id="art-key-state">
        {art.aiKey
          ? t('art.key.current', { provider: PROVIDER_NAMES[art.aiKey.provider], last4: art.aiKey.last4, date: formatDate(saigonDate(art.aiKey.createdAt), locale) })
          : t('art.key.none')}
      </p>
      {editing ? (
        <form
          className="art-key-form"
          data-id={form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          <SelectField
            form={form}
            name="provider"
            label={t('art.key.provider')}
            required
            value={provider}
            onChange={(value) => setProvider(AI_PROVIDERS.find((p) => p === value) ?? 'openai')}
            options={AI_PROVIDERS.map((p) => ({ value: p, label: PROVIDER_NAMES[p] }))}
          />
          <TextField form={form} name="key" type="password" label={t('art.key.value')} hint={t('art.key.valueHint')} required value={key} onChange={setKey} maxLength={256} />
          <FormActions form={form} busy={busy} error={null} saveLabel={t('art.key.save')} onCancel={art.aiKey ? () => setEditing(false) : undefined} />
        </form>
      ) : (
        <div className="art-buttons">
          <button type="button" className="shell-btn btn-secondary" disabled={busy} onClick={() => setEditing(true)} data-id="art-key-change">
            {t('art.key.change')}
          </button>
          <button
            type="button"
            className="shell-btn btn-secondary"
            disabled={busy}
            data-id="art-key-remove"
            onClick={() => {
              if (window.confirm(t('art.key.removeConfirm'))) void run(deleteAiKey, null);
            }}
          >
            {t('art.key.remove')}
          </button>
        </div>
      )}
      {note ? (
        <p className="notice" role="status" data-id="art-key-note">
          {note}
        </p>
      ) : null}
      {failure ? (
        <p className="form-error" role="alert" data-id="art-key-error">
          {failure}
        </p>
      ) : null}
    </div>
  );
}
