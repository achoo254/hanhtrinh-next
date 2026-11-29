/**
 * The public CV (`/@slug`): the one place that reads an account's data for someone who is not that account. It is a
 * whitelist on purpose: it reads only the profile, jobs, their achievements, skills, certifications and finished job
 * pictures, column by column, and never imports a career repository. Income, salary, goals, milestones, journal and
 * the assessment are out of its reach, not merely filtered (public-cv.test.ts checks the imports). Each section
 * appears only when the person switched it on, and nothing at all unless the CV is public.
 */
import {
  ACHIEVEMENT_TRANSLATED_FIELDS,
  artJobs,
  CERTIFICATION_TRANSLATED_FIELDS,
  certifications,
  POSITION_TRANSLATED_FIELDS,
  positionAchievements,
  positions,
  profiles,
  readFieldTranslations,
  readTranslations,
  SKILL_TRANSLATED_FIELDS,
  skills,
  type AchievementTranslations,
  type CertificationTranslations,
  type Db,
  type PositionTranslations,
  type SkillTranslations,
  type Translations,
} from '@hanhtrinh/db';
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';

export interface PublicAchievement {
  readonly kind: string;
  readonly title: string;
  readonly description: string | null;
  readonly achievedOn: string | null;
  /** Title and description in English and Simplified Chinese (only those); null when none. */
  readonly translations: AchievementTranslations | null;
}

export interface PublicPosition {
  readonly title: string;
  readonly company: string;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly description: string | null;
  /** Title and description in English and Simplified Chinese (only those); null when none. */
  readonly translations: PositionTranslations | null;
  /** Only with the achievements section on. */
  readonly achievements?: readonly PublicAchievement[];
  /** Only with the pictures section on, when the job has a drawn picture. */
  readonly pictureUrl?: string;
}

export interface PublicCertification {
  readonly name: string;
  readonly issuer: string | null;
  readonly issuedOn: string | null;
  /** Name and issuer in English and Simplified Chinese (only those); null when none. */
  readonly translations: CertificationTranslations | null;
}

export interface PublicSkill {
  readonly name: string;
  readonly level: number;
  /** The name in English and Simplified Chinese (only those); null when none. */
  readonly translations: SkillTranslations | null;
}

export interface PublicCv {
  readonly slug: string;
  readonly displayName: string | null;
  readonly theme: string;
  readonly indexable: boolean;
  readonly headline?: string | null;
  readonly bio?: string | null;
  /** The headline and bio in English and Simplified Chinese, sent with them (bio section on); null when none. */
  readonly headlineTranslations?: Translations | null;
  readonly bioTranslations?: Translations | null;
  readonly positions?: readonly PublicPosition[];
  readonly skills?: readonly PublicSkill[];
  readonly certifications?: readonly PublicCertification[];
  /** The newest drawn picture of a job shown, for the page's preview image; only with the pictures section on. */
  readonly heroUrl?: string;
}

interface PublicProfileRow {
  readonly accountId: string;
  readonly slug: string;
  readonly displayName: string | null;
  readonly headline: string | null;
  readonly bio: string | null;
  readonly headlineTranslations: unknown;
  readonly bioTranslations: unknown;
  readonly showBio: boolean;
  readonly showPositions: boolean;
  readonly showAchievements: boolean;
  readonly showSkills: boolean;
  readonly showCertifications: boolean;
  readonly showArt: boolean;
  readonly cvTheme: string;
  readonly cvIndexable: boolean;
}

/** The profile behind a slug, only while its CV is public. */
async function publicProfile(db: Db, slug: string): Promise<PublicProfileRow | null> {
  const [row] = await db
    .select({
      accountId: profiles.accountId,
      slug: profiles.slug,
      displayName: profiles.displayName,
      headline: profiles.headline,
      bio: profiles.bio,
      headlineTranslations: profiles.headlineTranslations,
      bioTranslations: profiles.bioTranslations,
      showBio: profiles.showBio,
      showPositions: profiles.showPositions,
      showAchievements: profiles.showAchievements,
      showSkills: profiles.showSkills,
      showCertifications: profiles.showCertifications,
      showArt: profiles.showArt,
      cvTheme: profiles.cvTheme,
      cvIndexable: profiles.cvIndexable,
    })
    .from(profiles)
    .where(and(eq(profiles.slug, slug), eq(profiles.cvPublic, true)));
  return row ?? null;
}

export const publicArtUrl = (slug: string, jobId: string): string => `/api/public/${encodeURIComponent(slug)}/art/${jobId}`;

/** The newest finished picture of each job of the account, by job id. */
async function picturesOfPositions(db: Db, accountId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: artJobs.id, positionId: artJobs.positionId })
    .from(artJobs)
    .where(and(eq(artJobs.accountId, accountId), eq(artJobs.kind, 'image'), eq(artJobs.status, 'done'), isNotNull(artJobs.positionId)))
    .orderBy(desc(artJobs.finishedAt));
  const byPosition = new Map<string, string>();
  for (const row of rows) if (row.positionId && !byPosition.has(row.positionId)) byPosition.set(row.positionId, row.id);
  return byPosition;
}

const hasText = (text: string | null | undefined): boolean => typeof text === 'string' && text.trim() !== '';

/**
 * The translatable fields of `record` whose original still has text. A translation only stands in for its original:
 * once the owner clears a text (say, to take something off the CV), its translations leave the public CV too.
 */
function withOriginal<F extends string>(record: { readonly [K in F]?: string | null }, fields: readonly F[]): F[] {
  return fields.filter((field) => hasText(record[field]));
}

/** The public CV of a slug; null when no CV is public at that address. */
export async function publicCv(db: Db, slug: string): Promise<PublicCv | null> {
  const profile = await publicProfile(db, slug);
  if (!profile) return null;
  const { accountId } = profile;
  let cv: PublicCv = { slug: profile.slug, displayName: profile.displayName, theme: profile.cvTheme, indexable: profile.cvIndexable };
  if (profile.showBio) {
    // Same switch as the original texts; only the known languages leave the database (readTranslations).
    cv = {
      ...cv,
      headline: profile.headline,
      bio: profile.bio,
      headlineTranslations: hasText(profile.headline) ? readTranslations(profile.headlineTranslations) : null,
      bioTranslations: hasText(profile.bio) ? readTranslations(profile.bioTranslations) : null,
    };
  }

  if (profile.showPositions) {
    const jobs = await db
      .select({
        id: positions.id,
        title: positions.title,
        company: positions.company,
        startDate: positions.startDate,
        endDate: positions.endDate,
        description: positions.description,
        translations: positions.translations,
      })
      .from(positions)
      .where(eq(positions.accountId, accountId))
      .orderBy(desc(positions.startDate));
    const achievements = profile.showAchievements
      ? await db
          .select({
            positionId: positionAchievements.positionId,
            kind: positionAchievements.kind,
            title: positionAchievements.title,
            description: positionAchievements.description,
            achievedOn: positionAchievements.achievedOn,
            translations: positionAchievements.translations,
          })
          .from(positionAchievements)
          .where(eq(positionAchievements.accountId, accountId))
          .orderBy(asc(positionAchievements.achievedOn))
      : [];
    const pictures = profile.showArt ? await picturesOfPositions(db, accountId) : new Map<string, string>();
    // Translations leave the database only as the known languages and fields of each kind (readFieldTranslations).
    const shownAchievements = (positionId: string): PublicAchievement[] =>
      achievements
        .filter((a) => a.positionId === positionId)
        .map(({ positionId: _positionId, translations, ...a }) => ({ ...a, translations: readFieldTranslations(translations, withOriginal(a, ACHIEVEMENT_TRANSLATED_FIELDS)) }));
    const shown: PublicPosition[] = jobs.map(({ id, translations, ...job }) => {
      const picture = pictures.get(id);
      return {
        ...job,
        translations: readFieldTranslations(translations, withOriginal(job, POSITION_TRANSLATED_FIELDS)),
        ...(profile.showAchievements ? { achievements: shownAchievements(id) } : {}),
        ...(picture ? { pictureUrl: publicArtUrl(profile.slug, picture) } : {}),
      };
    });
    const hero = shown.find((job) => job.pictureUrl)?.pictureUrl;
    cv = { ...cv, positions: shown, ...(hero ? { heroUrl: hero } : {}) };
  }

  if (profile.showSkills) {
    const rows = await db
      .select({ name: skills.name, level: skills.level, translations: skills.translations })
      .from(skills)
      .where(eq(skills.accountId, accountId))
      .orderBy(desc(skills.level), asc(skills.name));
    cv = { ...cv, skills: rows.map((s) => ({ ...s, translations: readFieldTranslations(s.translations, withOriginal(s, SKILL_TRANSLATED_FIELDS)) })) };
  }
  if (profile.showCertifications) {
    const rows = await db
      .select({ name: certifications.name, issuer: certifications.issuer, issuedOn: certifications.issuedOn, translations: certifications.translations })
      .from(certifications)
      .where(eq(certifications.accountId, accountId))
      .orderBy(desc(certifications.issuedOn));
    cv = { ...cv, certifications: rows.map((c) => ({ ...c, translations: readFieldTranslations(c.translations, withOriginal(c, CERTIFICATION_TRANSLATED_FIELDS)) })) };
  }
  return cv;
}

/**
 * A picture the public CV shows: a finished picture of one of the account's jobs, only while the CV is public with
 * its jobs and pictures on. Null otherwise (the account id and media type to serve it otherwise).
 */
export async function publicPicture(db: Db, slug: string, jobId: string): Promise<{ accountId: string; mediaType: string } | null> {
  const profile = await publicProfile(db, slug);
  if (!profile?.showArt || !profile.showPositions) return null;
  const [row] = await db
    .select({ mime: artJobs.resultMime })
    .from(artJobs)
    .where(and(eq(artJobs.id, jobId), eq(artJobs.accountId, profile.accountId), eq(artJobs.kind, 'image'), eq(artJobs.status, 'done'), isNotNull(artJobs.positionId)));
  return row?.mime ? { accountId: profile.accountId, mediaType: row.mime } : null;
}
