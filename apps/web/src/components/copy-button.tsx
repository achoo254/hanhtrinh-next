/** A button that copies `text` to the clipboard, then says whether it worked (a status line, announced). */
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import '../styles/copy-button.css';

export function CopyButton({ text, label, id }: { readonly text: string; readonly label: string; readonly id: string }): ReactNode {
  const { t } = useI18n();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  return (
    <span className="copy-action">
      <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => void copy()} data-id={id}>
        {label}
      </button>
      <span role="status" className={state === 'failed' ? 'form-error' : 'copy-status'} data-id={`${id}-status`}>
        {state === 'copied' ? t('connectAi.copied') : state === 'failed' ? t('connectAi.copyFailed') : ''}
      </span>
    </span>
  );
}
