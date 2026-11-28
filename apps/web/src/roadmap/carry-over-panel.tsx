/**
 * "Move to next year" for an unfinished goal whose target year has come: a button that opens a small inline dialog
 * asking why (required, kept in the goal's history). Focus goes to the reason when it opens and back to the button
 * when it closes; Escape closes it.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../api';
import { errorMessage } from '../career/api-error-message';
import { TextAreaField } from '../components/form-fields';
import { useI18n, type Translate } from '../i18n';
import { carryOverGoal } from './roadmap-api';
import type { Goal } from './roadmap-types';

/** The two refusals only a carry-over gets, in words; anything else as every form says it. */
function carryOverError(error: unknown, t: Translate): string {
  if (error instanceof ApiError && error.code === 'goal-achieved') return t('carry.achieved');
  if (error instanceof ApiError && error.code === 'goal-not-due') return t('carry.notDue');
  return errorMessage(error, t);
}

export function CarryOverPanel({ goal, saved }: { readonly goal: Goal; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const panel = useRef<HTMLDivElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);
  const nextYear = goal.targetYear + 1;

  useEffect(() => {
    if (open) panel.current?.querySelector('textarea')?.focus();
    else if (wasOpen.current) opener.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const close = useCallback((): void => {
    setOpen(false);
    setReason('');
    setError(null);
    setFieldError(undefined);
  }, []);

  // Escape inside the open dialog closes it (listened on the panel: the dialog itself is not an interactive element).
  useEffect(() => {
    const element = panel.current;
    if (!open || !element) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    element.addEventListener('keydown', onKey);
    return () => element.removeEventListener('keydown', onKey);
  }, [open, close]);

  const confirm = async (): Promise<void> => {
    if (reason.trim() === '') {
      setFieldError(t('common.required'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await carryOverGoal(goal.id, reason.trim());
      close();
      saved();
    } catch (failure) {
      setError(carryOverError(failure, t));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => setOpen(true)} ref={opener} data-id="carry-open">
        {t('carry.open')}
      </button>
    );
  }
  return (
    <div
      className="carry-panel"
      role="dialog"
      aria-labelledby={titleId}
      ref={panel}
      data-id="carry-dialog"
    >
      <form
        className="record-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <h4 className="nested-title" id={titleId}>
          {t('carry.title', { title: goal.title, year: nextYear })}
        </h4>
        <p className="record-meta">{t('carry.why')}</p>
        <TextAreaField form="carry" name="reason" label={t('carry.reason')} value={reason} onChange={setReason} required maxLength={1000} rows={2} error={fieldError} />
        {error ? (
          <p className="form-error" role="alert" data-id="carry-error">
            {error}
          </p>
        ) : null}
        <div className="form-buttons">
          <button type="submit" className="shell-btn shell-btn-primary" disabled={busy} aria-busy={busy} data-id="carry-confirm">
            {busy ? t('common.saving') : t('carry.submit', { year: nextYear })}
          </button>
          <button type="button" className="shell-btn btn-secondary" onClick={close} disabled={busy} data-id="carry-cancel">
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </div>
  );
}
