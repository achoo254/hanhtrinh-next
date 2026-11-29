/**
 * One recommendation: kind, priority and status, the reason, suggested resources, and what can be done with it.
 * New: make it a roadmap goal, dismiss it (an inline form; the reason is required, the AI reads it next time) or mark
 * it done. Made a goal: a link to the roadmap and "done". Dismissed or done: reopen. Each action shows the
 * recommendation as the server returns it.
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../api';
import { errorMessage } from '../career/api-error-message';
import { FormActions, TextAreaField } from '../components/form-fields';
import { useI18n, type Translate } from '../i18n';
import {
  acceptRecommendation,
  dismissRecommendation,
  DISMISS_REASON_MAX,
  markRecommendationDone,
  reopenRecommendation,
  type Recommendation,
} from './assessment-api';
import { ExternalLink } from './assessment-sections';

function actionError(error: unknown, t: Translate): string {
  if (error instanceof ApiError && error.code === 'already-accepted') return t('assessment.alreadyAccepted');
  return errorMessage(error, t);
}

function DismissForm({ recommendation, onDismissed, onCancel }: { readonly recommendation: Recommendation; readonly onDismissed: (r: Recommendation) => void; readonly onCancel: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'dismiss-form';
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    const trimmed = reason.trim();
    if (trimmed === '') {
      setReasonError(t('common.required'));
      setFormError(t('error.checkFields'));
      return;
    }
    setReasonError(undefined);
    setFormError(null);
    setBusy(true);
    try {
      onDismissed(await dismissRecommendation(recommendation.id, trimmed));
    } catch (error) {
      setFormError(actionError(error, t));
      setBusy(false);
    }
  };

  return (
    <form
      className="record-form dismiss-form"
      data-id={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextAreaField
        form={form}
        name="reason"
        label={t('assessment.dismissReason')}
        hint={t('assessment.dismissHint')}
        value={reason}
        onChange={setReason}
        required
        maxLength={DISMISS_REASON_MAX}
        error={reasonError}
        rows={2}
      />
      <FormActions form={form} busy={busy} error={formError} onCancel={onCancel} saveLabel={t('assessment.dismissSubmit')} />
    </form>
  );
}

export function RecommendationCard({ recommendation, onChange }: { readonly recommendation: Recommendation; readonly onChange: (r: Recommendation) => void }): ReactNode {
  const { t } = useI18n();
  const r = recommendation;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState(false);
  const [madeGoal, setMadeGoal] = useState<string | null>(null);
  const titleId = `recommendation-${r.id}-title`;

  const run = async (action: () => Promise<Recommendation>): Promise<void> => {
    setBusy(true);
    setError(null);
    setMadeGoal(null);
    try {
      onChange(await action());
    } catch (failure) {
      setError(actionError(failure, t));
    } finally {
      setBusy(false);
    }
  };

  const accept = (): Promise<void> =>
    run(async () => {
      const accepted = await acceptRecommendation(r.id);
      setMadeGoal(accepted.goal.title);
      return accepted.recommendation;
    });

  return (
    <li className={`shell-card record recommendation recommendation-${r.status}`} data-id="recommendation" data-status={r.status}>
      <p className="record-meta">
        <span className="badge" data-id="recommendation-kind">
          {t(`assessment.kind.${r.kind}`)}
        </span>
        <span data-id="recommendation-priority">{t('assessment.priority', { priority: r.priority })}</span>
        <span className={r.status === 'new' ? 'badge' : 'badge badge-muted'} data-id="recommendation-status">
          {t(`assessment.status.${r.status}`)}
        </span>
      </p>
      <h3 className="record-title" id={titleId}>
        {r.title}
      </h3>
      <p className="record-desc">{r.reason}</p>
      {r.resources.length > 0 ? (
        <div className="recommendation-resources">
          <h4 className="nested-title">{t('assessment.resources')}</h4>
          <ul className="link-list">
            {r.resources.map((resource, i) => (
              <li key={`${i}-${resource.url}`}>
                <ExternalLink href={resource.url} id="recommendation-resource">
                  {resource.title}
                </ExternalLink>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {r.status === 'dismissed' && r.dismissReason ? (
        <p className="record-line muted" data-id="recommendation-dismiss-reason">
          {t('assessment.dismissedBecause', { reason: r.dismissReason })}
        </p>
      ) : null}
      {madeGoal !== null ? (
        <p className="notice" role="status" data-id="recommendation-accepted">
          {t('assessment.accepted', { title: madeGoal })}{' '}
          <Link to="/roadmap" data-id="recommendation-open-roadmap">
            {t('assessment.openRoadmap')}
          </Link>
        </p>
      ) : null}
      {dismissing ? (
        <DismissForm
          recommendation={r}
          onCancel={() => setDismissing(false)}
          onDismissed={(updated) => {
            setDismissing(false);
            onChange(updated);
          }}
        />
      ) : (
        <div className="record-actions recommendation-actions" role="group" aria-labelledby={titleId}>
          {r.status === 'new' ? (
            <>
              <button type="button" className="shell-btn shell-btn-primary btn-small" onClick={() => void accept()} disabled={busy} aria-busy={busy} data-id="recommendation-accept">
                {t('assessment.accept')}
              </button>
              <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => setDismissing(true)} disabled={busy} data-id="recommendation-dismiss">
                {t('assessment.dismiss')}
              </button>
            </>
          ) : null}
          {r.status === 'accepted' && madeGoal === null ? (
            <Link to="/roadmap" className="shell-btn btn-secondary btn-small" data-id="recommendation-roadmap">
              {t('assessment.openRoadmap')}
            </Link>
          ) : null}
          {r.status === 'new' || r.status === 'accepted' ? (
            <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => void run(() => markRecommendationDone(r.id))} disabled={busy} data-id="recommendation-done">
              {t('assessment.done')}
            </button>
          ) : (
            <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => void run(() => reopenRecommendation(r.id))} disabled={busy} data-id="recommendation-reopen">
              {t('assessment.reopen')}
            </button>
          )}
        </div>
      )}
      {error ? (
        <p className="form-error" role="alert" data-id="recommendation-error">
          {error}
        </p>
      ) : null}
    </li>
  );
}
