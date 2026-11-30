/** /profile: display name, headline, bio (with their English and Chinese versions for the public CV) and the link name (slug); below, the public CV settings, the Telegram reminders and the portrait for the AI pictures. */
import { useState, type ReactNode } from 'react';
import { PortraitPanel } from '../art/portrait-panel';
import { getProfile, updateProfile, type ProfileInput, type TranslationsInput } from '../career/career-api';
import type { Profile } from '../career/career-types';
import { TRANSLATION_LOCALES, type TranslationLocale } from '../career/translations';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { FormActions, TextAreaField, TextField } from '../components/form-fields';
import { textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { PublicCvSettings } from '../public-cv/public-cv-settings';
import { TelegramReminders } from '../reminders/telegram-reminders';

/** Same rule as the server: lowercase letters and digits, single hyphens between, 3–30 characters. */
/** The API names of the translation fields, so a server refusal lands under its box. */
const TRANSLATION_FIELDS = ['headlineTranslations.en', 'headlineTranslations.zh-CN', 'bioTranslations.en', 'bioTranslations.zh-CN'] as const;

export const isValidSlug = (value: string): boolean => value.length >= 3 && value.length <= 30 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

/**
 * The translation boxes changed since the form opened or last saved, blank as null. The server keeps every language
 * left out, so what the owner's AI wrote or removed meanwhile (over MCP) survives a save that never touched its box.
 */
function changedTranslations(before: Readonly<Record<TranslationLocale, string>>, boxes: Readonly<Record<TranslationLocale, string>>): TranslationsInput {
  const changed: { [L in TranslationLocale]?: string | null } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const text = textOrNull(boxes[locale]);
    if (text !== textOrNull(before[locale])) changed[locale] = text;
  }
  return changed;
}

function ProfileForm({ profile, saved }: { readonly profile: Profile; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'profile-form';
  const [v, set] = useFormValues(() => ({
    displayName: profile.displayName ?? '',
    headline: profile.headline ?? '',
    bio: profile.bio ?? '',
    slug: profile.slug,
    headlineEn: profile.headlineTranslations?.en ?? '',
    headlineZh: profile.headlineTranslations?.['zh-CN'] ?? '',
    bioEn: profile.bioTranslations?.en ?? '',
    bioZh: profile.bioTranslations?.['zh-CN'] ?? '',
  }));
  // The boxes as they were when the form opened or last saved, never a profile read since: only what was changed here is sent.
  const [before, setBefore] = useState(v);
  const [savedNote, setSavedNote] = useState(false);
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['displayName', 'headline', 'bio', 'slug', ...TRANSLATION_FIELDS]);

  const onSubmit = async (): Promise<void> => {
    setSavedNote(false);
    const errors: Record<string, string> = {};
    const slug = v.slug.trim().toLowerCase();
    if (!isValidSlug(slug)) errors.slug = t('profile.slugInvalid');
    const patch: ProfileInput = {
      ...(v.displayName === before.displayName ? {} : { displayName: textOrNull(v.displayName) }),
      ...(v.headline === before.headline ? {} : { headline: textOrNull(v.headline) }),
      ...(v.bio === before.bio ? {} : { bio: textOrNull(v.bio) }),
      headlineTranslations: changedTranslations({ en: before.headlineEn, 'zh-CN': before.headlineZh }, { en: v.headlineEn, 'zh-CN': v.headlineZh }),
      bioTranslations: changedTranslations({ en: before.bioEn, 'zh-CN': before.bioZh }, { en: v.bioEn, 'zh-CN': v.bioZh }),
      ...(v.slug === before.slug ? {} : { slug }),
    };
    const ok = await submit(errors, async () => {
      await updateProfile(patch);
    });
    if (ok) {
      setBefore(v);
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
      <fieldset className="cv-fieldset" data-id="profile-translations" aria-describedby="profile-translations-hint">
        <legend className="field-label">{t('profile.translations')}</legend>
        <p className="field-hint" id="profile-translations-hint">
          {t('profile.translationsHint')}
        </p>
        <div className="form-grid">
          <TextField form={form} name="headlineTranslations.en" label={t('profile.headlineEn')} value={v.headlineEn} onChange={set('headlineEn')} maxLength={200} error={fieldErrors['headlineTranslations.en']} />
          <TextField form={form} name="headlineTranslations.zh-CN" label={t('profile.headlineZh')} value={v.headlineZh} onChange={set('headlineZh')} maxLength={200} error={fieldErrors['headlineTranslations.zh-CN']} />
        </div>
        <TextAreaField form={form} name="bioTranslations.en" label={t('profile.bioEn')} value={v.bioEn} onChange={set('bioEn')} maxLength={5000} rows={4} error={fieldErrors['bioTranslations.en']} />
        <TextAreaField form={form} name="bioTranslations.zh-CN" label={t('profile.bioZh')} value={v.bioZh} onChange={set('bioZh')} maxLength={5000} rows={4} error={fieldErrors['bioTranslations.zh-CN']} />
      </fieldset>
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
      {loaded.state === 'ready' ? (
        <>
          <ProfileForm profile={loaded.data} saved={reload} />
          <PublicCvSettings profile={loaded.data} saved={reload} />
        </>
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
      <TelegramReminders />
      <PortraitPanel />
    </CareerPage>
  );
}
