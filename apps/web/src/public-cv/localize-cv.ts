/**
 * The public CV in the viewer's language: every translated text (headline, bio, each job's title and description, each
 * project's or achievement's title and description, each certification's name and issuer, each skill's name) replaced by its translation
 * in `locale` when the owner wrote one, else left as the original. Never blank: a missing translation is the original.
 * The page, on screen and in print, renders what this returns.
 */
import type { PublicAchievement, PublicCertification, PublicCv, PublicPosition, PublicSkill } from '../career/public-cv-types';
import { localized, localizedField } from '../career/translations';
import type { Locale } from '../i18n';

const localizeAchievement = (a: PublicAchievement, locale: Locale): PublicAchievement => ({
  ...a,
  title: localizedField(a.title, a.translations, 'title', locale),
  description: localizedField(a.description, a.translations, 'description', locale),
});

const localizePosition = (p: PublicPosition, locale: Locale): PublicPosition => ({
  ...p,
  title: localizedField(p.title, p.translations, 'title', locale),
  description: localizedField(p.description, p.translations, 'description', locale),
  ...(p.achievements ? { achievements: p.achievements.map((a) => localizeAchievement(a, locale)) } : {}),
});

const localizeCertification = (c: PublicCertification, locale: Locale): PublicCertification => ({
  ...c,
  name: localizedField(c.name, c.translations, 'name', locale),
  issuer: localizedField(c.issuer, c.translations, 'issuer', locale),
});

const localizeSkill = (s: PublicSkill, locale: Locale): PublicSkill => ({ ...s, name: localizedField(s.name, s.translations, 'name', locale) });

export function localizeCv(cv: PublicCv, locale: Locale): PublicCv {
  return {
    ...cv,
    headline: localized(cv.headline, cv.headlineTranslations, locale),
    bio: localized(cv.bio, cv.bioTranslations, locale),
    ...(cv.positions ? { positions: cv.positions.map((p) => localizePosition(p, locale)) } : {}),
    ...(cv.skills ? { skills: cv.skills.map((s) => localizeSkill(s, locale)) } : {}),
    ...(cv.certifications ? { certifications: cv.certifications.map((c) => localizeCertification(c, locale)) } : {}),
  };
}
