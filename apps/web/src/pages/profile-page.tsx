/** /profile: display name, headline, bio and the link name (slug) of the later public CV page. */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { getProfile, updateProfile, type ProfileInput } from '../career/career-api';
import type { Profile } from '../career/career-types';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { FormActions, TextAreaField, TextField } from '../components/form-fields';
import { textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';

/** Same rule as the server: lowercase letters and digits, single hyphens between, 3–30 characters. */
export const isValidSlug = (value: string): boolean => value.length >= 3 && value.length <= 30 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

function ProfileForm({ profile, saved }: { readonly profile: Profile; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'profile-form';
  const [v, set] = useFormValues(() => ({
    displayName: profile.displayName ?? '',
    headline: profile.headline ?? '',
    bio: profile.bio ?? '',
    slug: profile.slug,
  }));
  const [savedNote, setSavedNote] = useState(false);
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['displayName', 'headline', 'bio', 'slug']);

  const onSubmit = async (): Promise<void> => {
    setSavedNote(false);
    const errors: Record<string, string> = {};
    const slug = v.slug.trim().toLowerCase();
    if (!isValidSlug(slug)) errors.slug = t('profile.slugInvalid');
    const patch: ProfileInput = {
      displayName: textOrNull(v.displayName),
      headline: textOrNull(v.headline),
      bio: textOrNull(v.bio),
      ...(slug === profile.slug ? {} : { slug }),
    };
    const ok = await submit(errors, async () => {
      await updateProfile(patch);
    });
    if (ok) {
      setSavedNote(true);
      saved();
    }
  };

  return (
    <form
      className="shell-card editor record-form"
      data-id={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="displayName" label={t('profile.displayName')} value={v.displayName} onChange={set('displayName')} maxLength={100} error={fieldErrors.displayName} />
        <TextField form={form} name="slug" label={t('profile.slug')} hint={t('profile.slugHint')} value={v.slug} onChange={set('slug')} required maxLength={30} error={fieldErrors.slug} />
      </div>
      <TextField form={form} name="headline" label={t('profile.headline')} hint={t('profile.headlineHint')} value={v.headline} onChange={set('headline')} maxLength={200} error={fieldErrors.headline} />
      <TextAreaField form={form} name="bio" label={t('profile.bio')} value={v.bio} onChange={set('bio')} maxLength={5000} rows={5} error={fieldErrors.bio} />
      {savedNote ? (
        <p className="notice" role="status" data-id="profile-saved">
          {t('common.saved')}
        </p>
      ) : null}
      <FormActions form={form} busy={busy} error={formError} />
    </form>
  );
}

export function ProfilePage(): ReactNode {
  const { t } = useI18n();
  const { loaded, reload } = useLoader(getProfile);
  return (
    <CareerPage id="profile" title={t('profile.title')} lede={t('profile.lede')}>
      {loaded.state === 'ready' ? <ProfileForm profile={loaded.data} saved={reload} /> : <LoadState loaded={loaded} onRetry={reload} />}
    </CareerPage>
  );
}

/** /connect-ai: what connecting your own AI will do. Personal tokens and the MCP server come in a later release. */
export function ConnectAiPage(): ReactNode {
  const { t } = useI18n();
  return (
    <CareerPage id="connect-ai" title={t('connect.title')}>
      <div className="shell-card editor prose-block" data-id="connect-ai-soon">
        <p>{t('connect.lede')}</p>
        <p>{t('connect.how')}</p>
        <p>
          {t('connect.meanwhile')}{' '}
          <Link to="/positions" data-id="connect-ai-form">
            {t('empty.form.cta')}
          </Link>
        </p>
      </div>
    </CareerPage>
  );
}
