/**
 * /cv-review: the owner sees the draft of their public CV exactly as others would, in each language, with what the
 * server's check found, and approves that very version. Each finding to confirm has its own box, and the boxes start
 * empty again whenever the draft changes. Approving is only possible here, never through MCP.
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { CheckboxField, FormActions, TextAreaField } from '../components/form-fields';
import { useFormSubmit } from '../components/use-form-submit';
import { useI18n, type Locale, type Translate } from '../i18n';
import { approveCv, CV_LOCALES, getCvReview, saveBannedTerms, type CvFinding, type CvReview } from './cv-review-api';
import { CvBody } from './public-cv-page';

const LANGUAGE_NAMES: Readonly<Record<Locale, string>> = { vi: 'Tiếng Việt', en: 'English', 'zh-CN': '中文' };
const APPROVE = 'cv-approve-form';
const BANNED = 'cv-banned-form';

/** "Project · Description (English)". */
const placeOf = (finding: CvFinding, t: Translate): string =>
  finding.field === null ? t('cvReview.whole') : `${finding.item ?? t('cvReview.profile')} · ${t(`cvReview.field.${finding.field}`)} (${LANGUAGE_NAMES[finding.locale]})`;
const summaryOf = (finding: CvFinding, t: Translate): string =>
  [t(`cvReview.rule.${finding.rule}`), ...(finding.matches.length > 0 ? [finding.matches.join(', ')] : [])].join(': ');

function ApproveForm({ review, saved }: { readonly review: CvReview; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  const { busy, formError, submit } = useFormSubmit([]);
  const blocking = review.findings.filter((f) => f.level === 'block');
  const toConfirm = review.findings.filter((f) => f.level === 'confirm');
  const ready = blocking.length === 0 && toConfirm.every((f) => confirmed.has(f.id));
  const toggle = (id: string, checked: boolean): void =>
    setConfirmed((current) => new Set(checked ? [...current, id] : [...current].filter((other) => other !== id)));
  const onSubmit = async (): Promise<void> => {
    if (await submit({}, async () => void (await approveCv(review.version, [...confirmed])))) saved();
  };
  const status = review.upToDate ? 'cvReview.status.current' : review.approved ? 'cvReview.status.changed' : 'cvReview.status.none';
  return (
    <form
      className="shell-card editor record-form"
      data-id={APPROVE}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <p className="notice" role="status" data-id="cv-review-status">
        {t(status)} {t(review.live ? 'cvReview.live' : review.cvPublic ? 'cvReview.offSwitchOn' : 'cvReview.off')}
      </p>
      {review.findings.length === 0 ? <p data-id="cv-review-clean">{t('cvReview.clean')}</p> : null}
      {blocking.length > 0 ? (
        <section data-id="cv-review-blocking">
          <h2 className="section-title">{t('cvReview.blocked')}</h2>
          <ul className="cv-findings">
            {blocking.map((finding) => (
              <li key={finding.id}>
                <b>{placeOf(finding, t)}</b>
                <span className="field-error">{summaryOf(finding, t)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {toConfirm.length > 0 && !review.upToDate ? (
        <fieldset className="cv-fieldset" data-id="cv-review-confirm">
          <legend className="section-title">{t('cvReview.confirm')}</legend>
          {toConfirm.map((finding) => (
            <CheckboxField
              key={finding.id}
              form={APPROVE}
              name={finding.id}
              label={placeOf(finding, t)}
              hint={summaryOf(finding, t)}
              checked={confirmed.has(finding.id)}
              onChange={(checked) => toggle(finding.id, checked)}
            />
          ))}
        </fieldset>
      ) : null}
      <p className="field-hint">{t('cvReview.limits')}</p>
      <p className="cv-review-links">
        <Link to="/positions">{t('cvReview.edit')}</Link> <Link to="/profile#public-cv">{t('cvReview.editProfile')}</Link>
      </p>
      {formError ? (
        <p className="form-error" role="alert" data-id={`${APPROVE}-error`}>
          {formError}
        </p>
      ) : null}
      {review.upToDate ? null : (
        <div className="form-buttons">
          <button type="submit" className="shell-btn shell-btn-primary" aria-busy={busy} disabled={busy || !ready} data-id={`${APPROVE}-save`}>
            {t(busy ? 'cvReview.approving' : 'cvReview.approve')}
          </button>
        </div>
      )}
    </form>
  );
}

function BannedTermsForm({ review, saved }: { readonly review: CvReview; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const [text, setText] = useState(review.bannedTerms.join('\n'));
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['bannedTerms']);
  const onSubmit = async (): Promise<void> => {
    const terms = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    const invalid = terms.length > 200 || terms.some((term) => term.length > 100);
    if (await submit(invalid ? { bannedTerms: t('cvReview.bannedInvalid') } : {}, async () => void (await saveBannedTerms(terms)))) saved();
  };
  return (
    <form
      className="shell-card editor record-form"
      data-id={BANNED}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <TextAreaField form={BANNED} name="bannedTerms" label={t('cvReview.banned')} hint={t('cvReview.bannedHint')} value={text} onChange={setText} rows={4} error={fieldErrors.bannedTerms} />
      <FormActions form={BANNED} busy={busy} error={formError} saveLabel={t('cvReview.bannedSave')} />
    </form>
  );
}

function Preview({ review }: { readonly review: CvReview }): ReactNode {
  const { t, locale } = useI18n();
  const [shown, setShown] = useState<Locale>(locale);
  return (
    <section aria-labelledby="cv-preview-title" data-id="cv-review-preview">
      <h2 className="section-title" id="cv-preview-title">
        {t('cvReview.preview')}
      </h2>
      <div className="form-buttons cv-preview-languages" role="group" aria-label={t('cvReview.previewLanguage')}>
        {CV_LOCALES.map((language) => (
          <button
            key={language}
            type="button"
            className={language === shown ? 'shell-btn shell-btn-primary' : 'shell-btn btn-secondary'}
            aria-pressed={language === shown}
            onClick={() => setShown(language)}
            data-id={`cv-preview-${language}`}
          >
            {LANGUAGE_NAMES[language]}
          </button>
        ))}
      </div>
      <CvBody cv={review.cv} preview={shown} />
    </section>
  );
}

export function CvReviewPage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(getCvReview);
  return (
    <CareerPage id="cv-review" title={t('cvReview.title')} lede={t('cvReview.lede')}>
      {loaded.state === 'ready' ? (
        <>
          <Preview review={loaded.data} />
          <ApproveForm key={loaded.data.version} review={loaded.data} saved={reload} />
          <BannedTermsForm review={loaded.data} saved={reload} />
        </>
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
