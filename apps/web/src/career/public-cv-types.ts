/**
 * The public CV of `GET /api/public/:slug` (apps/server/src/public/public-cv.ts), read defensively. A section is
 * undefined when its owner left it off, so the page shows nothing for it; there is never an amount, goal or journal
 * line in it. Each record comes with its translations (null when none); the page picks the viewer's language.
 */
import { cvTheme, type CvTheme } from './career-types';
import { bool, int, optionalList, record, str, strOrNull } from './read-json';
import {
  ACHIEVEMENT_TRANSLATED_FIELDS,
  CERTIFICATION_TRANSLATED_FIELDS,
  POSITION_TRANSLATED_FIELDS,
  readFieldTranslations,
  SKILL_TRANSLATED_FIELDS,
  readTranslations,
  type AchievementTranslations,
  type CertificationTranslations,
  type PositionTranslations,
  type SkillTranslations,
  type Translations,
} from './translations';

export interface PublicAchievement {
  readonly kind: string;
  readonly title: string;
  readonly description: string | null;
  readonly achievedOn: string | null;
  readonly translations: AchievementTranslations | null;
}

export interface PublicPosition {
  readonly title: string;
  readonly company: string;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly description: string | null;
  readonly translations: PositionTranslations | null;
  readonly achievements?: readonly PublicAchievement[];
  /** A same-origin `/api/public/...` picture URL, only when drawn and shown. */
  readonly pictureUrl?: string;
}

export interface PublicCertification {
  readonly name: string;
  readonly issuer: string | null;
  readonly issuedOn: string | null;
  readonly translations: CertificationTranslations | null;
}

export interface PublicSkill {
  readonly name: string;
  readonly level: number;
  readonly translations: SkillTranslations | null;
}

export interface PublicCv {
  readonly slug: string;
  readonly displayName: string | null;
  readonly theme: CvTheme;
  readonly indexable: boolean;
  readonly headline?: string | null;
  readonly bio?: string | null;
  /** Sent with headline and bio; the page picks the viewer's language (see translations.ts). */
  readonly headlineTranslations?: Translations | null;
  readonly bioTranslations?: Translations | null;
  readonly positions?: readonly PublicPosition[];
  readonly skills?: readonly PublicSkill[];
  readonly certifications?: readonly PublicCertification[];
  /** The newest drawn picture of the shown jobs (same-origin), for the page's hero. */
  readonly heroUrl?: string;
}

function readPublicAchievement(item: unknown): PublicAchievement {
  const a = record(item, 'public achievement');
  return {
    kind: str(a, 'kind'),
    title: str(a, 'title'),
    description: strOrNull(a, 'description'),
    achievedOn: strOrNull(a, 'achievedOn'),
    translations: readFieldTranslations(a.translations, ACHIEVEMENT_TRANSLATED_FIELDS),
  };
}

function readPublicPosition(value: unknown, pictures: string): PublicPosition {
  const o = record(value, 'public position');
  const achievements = optionalList(o, 'achievements', readPublicAchievement);
  const picture = strOrNull(o, 'pictureUrl');
  return {
    title: str(o, 'title'),
    company: str(o, 'company'),
    startDate: str(o, 'startDate'),
    endDate: strOrNull(o, 'endDate'),
    description: strOrNull(o, 'description'),
    translations: readFieldTranslations(o.translations, POSITION_TRANSLATED_FIELDS),
    ...(achievements ? { achievements } : {}),
    // Only a picture this site serves for the CV is shown: never a link to somewhere else.
    ...(picture?.startsWith(pictures) ? { pictureUrl: picture } : {}),
  };
}

function readPublicCertification(item: unknown): PublicCertification {
  const c = record(item, 'public certification');
  return {
    name: str(c, 'name'),
    issuer: strOrNull(c, 'issuer'),
    issuedOn: strOrNull(c, 'issuedOn'),
    translations: readFieldTranslations(c.translations, CERTIFICATION_TRANSLATED_FIELDS),
  };
}

/** `pictures` is where this site serves the CV's pictures: the public address, or the owner's own in a review. */
export function readPublicCv(value: unknown, pictures = '/api/public/'): PublicCv {
  const o = record(value, 'public cv');
  const positions = optionalList(o, 'positions', (item) => readPublicPosition(item, pictures));
  const skills = optionalList(o, 'skills', (item): PublicSkill => {
    const s = record(item, 'public skill');
    return { name: str(s, 'name'), level: int(s, 'level'), translations: readFieldTranslations(s.translations, SKILL_TRANSLATED_FIELDS) };
  });
  const certifications = optionalList(o, 'certifications', readPublicCertification);
  return {
    slug: str(o, 'slug'),
    displayName: strOrNull(o, 'displayName'),
    theme: cvTheme(o.theme),
    indexable: bool(o, 'indexable'),
    ...('headline' in o ? { headline: strOrNull(o, 'headline') } : {}),
    ...('bio' in o ? { bio: strOrNull(o, 'bio') } : {}),
    ...('headlineTranslations' in o ? { headlineTranslations: readTranslations(o.headlineTranslations) } : {}),
    ...('bioTranslations' in o ? { bioTranslations: readTranslations(o.bioTranslations) } : {}),
    ...(positions ? { positions } : {}),
    ...(skills ? { skills } : {}),
    ...(certifications ? { certifications } : {}),
    ...(typeof o.heroUrl === 'string' && o.heroUrl.startsWith(pictures) ? { heroUrl: o.heroUrl } : {}),
  };
}
