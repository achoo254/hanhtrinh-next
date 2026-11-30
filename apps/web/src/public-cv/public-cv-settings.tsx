/**
 * The "CV công khai" section of /profile (`#public-cv`): the page on or off, a box per section, the theme, whether
 * search engines may index it, and its link with copy and view. One save button sends the choices changed here in one
 * PUT /api/profile, and nothing else: a tab left open never turns back on what was turned off since. The slug itself is edited in that form.
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { updateProfile, type ProfileInput } from '../career/career-api';
import { CV_SECTIONS, CV_THEMES, type CvSection, type CvTheme, type Profile } from '../career/career-types';
import { CheckboxField, FormActions } from '../components/form-fields';
import { useFormSubmit } from '../components/use-form-submit';
import { useI18n, type MessageKey } from '../i18n';
import { publicCvUrl } from './public-cv-url';

const FORM = 'public-cv-form';

/** Sections the server shows only inside the journey section. */
const NEEDS_POSITIONS: ReadonlySet<CvSection> = new Set(['showAchievements', 'showArt']);

const sectionLabel = (section: CvSection): MessageKey => `cvSettings.${section}`;
const themeLabel = (theme: CvTheme): MessageKey => `cvSettings.theme.${theme}`;

type CvValues = { cvPublic: boolean; cvIndexable: boolean; cvTheme: CvTheme } & Record<CvSection, boolean>;

const initialValues = (p: Profile): CvValues => ({
  cvPublic: p.cvPublic,
  cvIndexable: p.cvIndexable,
  cvTheme: p.cvTheme,
  showBio: p.showBio,
  showPositions: p.showPositions,
  showAchievements: p.showAchievements,
  showSkills: p.showSkills,
  showCertifications: p.showCertifications,
  showArt: p.showArt,
});

function CvLink({ profile }: { readonly profile: Profile }): ReactNode {
  const { t } = useI18n();
  const [note, setNote] = useState<{ readonly ok: boolean } | null>(null);
  const url = publicCvUrl(profile.slug);
  const copy = (): void => {
    setNote(null);
    // The Clipboard API is missing on insecure origins and in some embedded browsers.
    const writing = navigator.clipboard?.writeText(url) ?? Promise.reject(new Error('clipboard unavailable'));
    writing.then(
      () => setNote({ ok: true }),
      () => setNote({ ok: false }),
    );
  };
  return (
    <div className="field cv-link" data-id="public-cv-link-field">
      <span className="field-label">{t('cvSettings.link')}</span>
      <p className="cv-link-url">
        <code data-id="public-cv-link">{url}</code>
      </p>
      <p className="field-hint">{profile.cvPublic ? t('cvSettings.linkHint') : `${t('cvSettings.off')} ${t('cvSettings.linkHint')}`}</p>
      <div className="form-buttons">
        <button type="button" className="shell-btn btn-secondary" onClick={copy} data-id="public-cv-copy">
          {t('cvSettings.copy')}
        </button>
        <a className="shell-btn btn-secondary" href={`/@${profile.slug}`} target="_blank" rel="noopener" data-id="public-cv-view">
          {t('cvSettings.view')}
        </a>
      </div>
      {note ? (
        <p className={note.ok ? 'notice' : 'form-error'} role={note.ok ? 'status' : 'alert'} data-id="public-cv-copy-note">
          {t(note.ok ? 'cvSettings.copied' : 'cvSettings.copyFailed')}
        </p>
      ) : null}
    </div>
  );
}

function CvForm({ profile, saved }: { readonly profile: Profile; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  // What the server last said, under what the person changed and has not saved yet.
  const [known, setKnown] = useState({ profile, values: initialValues(profile) });
  if (known.profile !== profile) setKnown({ profile, values: initialValues(profile) });
  const [edits, setEdits] = useState<Partial<CvValues>>({});
  const v: CvValues = { ...known.values, ...edits };
  const set =
    <K extends keyof CvValues>(key: K) =>
    (value: CvValues[K]): void =>
      setEdits((current) => ({ ...current, [key]: value }));
  const [savedNote, setSavedNote] = useState(false);
  const { busy, formError, submit } = useFormSubmit([]);

  const onSubmit = async (): Promise<void> => {
    setSavedNote(false);
    // Every choice touched here, even one back at its first value: an "off" is always sent.
    const patch: ProfileInput = edits;
    const ok = await submit({}, async () => {
      const stored = initialValues(await updateProfile(patch));
      setKnown((current) => ({ ...current, values: stored }));
      // A choice touched again while saving stays to be saved.
      setEdits((current) => (current === edits ? {} : current));
    });
    if (ok) {
      setSavedNote(true);
      saved();
    }
  };

  return (
    <form
      className="shell-card editor record-form"
      data-id={FORM}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <p className="notice cv-review-link" data-id="public-cv-review-note">
        <span>{t('cvReview.why')}</span>{' '}
        <Link to="/cv-review" data-id="public-cv-review-link">
          {t('cvReview.open')}
        </Link>
      </p>
      <CheckboxField form={FORM} name="cvPublic" label={t('cvSettings.public')} hint={t('cvSettings.publicHint')} checked={v.cvPublic} onChange={set('cvPublic')} />
      <fieldset className="cv-fieldset">
        <legend className="field-label">{t('cvSettings.sections')}</legend>
        {CV_SECTIONS.map((section) => (
          <CheckboxField
            key={section}
            form={FORM}
            name={section}
            label={t(sectionLabel(section))}
            hint={NEEDS_POSITIONS.has(section) ? t('cvSettings.needsPositions') : undefined}
            checked={v[section]}
            onChange={set(section)}
          />
        ))}
      </fieldset>
      <fieldset className="cv-fieldset">
        <legend className="field-label">{t('cvSettings.theme')}</legend>
        {CV_THEMES.map((theme) => (
          <label key={theme} className="cv-radio">
            <input type="radio" name={`${FORM}-theme`} value={theme} checked={v.cvTheme === theme} onChange={() => set('cvTheme')(theme)} data-id={`${FORM}-theme-${theme}`} />
            <span>{t(themeLabel(theme))}</span>
          </label>
        ))}
      </fieldset>
      <CheckboxField form={FORM} name="cvIndexable" label={t('cvSettings.indexable')} hint={t('cvSettings.indexableHint')} checked={v.cvIndexable} onChange={set('cvIndexable')} />
      <p className="notice" data-id="public-cv-never">
        {t('cvSettings.never')}
      </p>
      <CvLink profile={profile} />
      {savedNote ? (
        <p className="notice" role="status" data-id="public-cv-saved">
          {t('common.saved')}
        </p>
      ) : null}
      <FormActions form={FORM} busy={busy} error={formError} />
    </form>
  );
}

export function PublicCvSettings({ profile, saved }: { readonly profile: Profile; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  return (
    <section className="cv-settings" id="public-cv" aria-labelledby="public-cv-title" data-id="public-cv-section">
      <h2 className="section-title" id="public-cv-title">
        {t('cvSettings.title')}
      </h2>
      <p className="page-lede">{t('cvSettings.lede')}</p>
      <CvForm profile={profile} saved={saved} />
    </section>
  );
}
