/**
 * The content of a public CV: built from an account's data (`draftCv`), frozen when its owner approves it, and cut
 * down to what is still there when shown (`withoutRemoved`). `draftCv` is a whitelist on purpose: it reads only the
 * profile, the jobs and achievements picked for the CV, skills, certifications and finished job pictures, column by
 * column, and never imports a career repository. Income, salary, goals, milestones, journal and the assessment are
 * out of its reach, not merely filtered (public-cv.test.ts checks the imports).
 */
import {
  ACHIEVEMENT_TRANSLATED_FIELDS,
  artJobs,
  CERTIFICATION_TRANSLATED_FIELDS,
  certifications,
  CV_THEMES,
  POSITION_TRANSLATED_FIELDS,
  positionAchievements,
  positions,
  profiles,
  readCvText,
  readFieldTranslations,
  readTranslations,
  SKILL_TRANSLATED_FIELDS,
  skills,
  TRANSLATION_LOCALES,
  type Db,
  type FieldTranslations,
  type Translations,
} from '@hanhtrinh/db';
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';

const text = z.string();
const textOrNull = text.nullable();
const translations = z.object({ en: text.optional(), 'zh-CN': text.optional() }).nullable();
const recordTranslations = z.object({ title: text.optional(), description: text.optional() }).optional();
const titled = z.object({
  /** The texts are the item's CV text, not its own. */
  usesCvText: z.boolean(),
  title: text,
  description: textOrNull,
  translations: z.object({ en: recordTranslations, 'zh-CN': recordTranslations }).nullable(),
});
const certificationTexts = z.object({ name: text.optional(), issuer: text.optional() }).optional();
const skillTexts = z.object({ name: text.optional() }).optional();

const Achievement = titled.extend({ id: text, kind: text, achievedOn: textOrNull });
const Position = titled.extend({
  id: text,
  company: text,
  startDate: text,
  endDate: textOrNull,
  achievements: z.array(Achievement).optional(),
  /** The drawn picture of the job (an art job id). */
  pictureId: text.optional(),
});
const Skill = z.object({ id: text, name: text, level: z.number(), translations: z.object({ en: skillTexts, 'zh-CN': skillTexts }).nullable() });
const Certification = z.object({
  id: text,
  name: text,
  issuer: textOrNull,
  issuedOn: textOrNull,
  translations: z.object({ en: certificationTexts, 'zh-CN': certificationTexts }).nullable(),
});

/** The stored shape of an approved CV. Parsing also fixes the key order, so equal contents serialize the same. */
export const CvContent = z.object({
  slug: text,
  displayName: textOrNull,
  theme: z.enum(CV_THEMES),
  indexable: z.boolean(),
  /** Present only with the section switched on, like each list below. */
  about: z.object({ headline: textOrNull, bio: textOrNull, headlineTranslations: translations, bioTranslations: translations }).optional(),
  positions: z.array(Position).optional(),
  skills: z.array(Skill).optional(),
  certifications: z.array(Certification).optional(),
});
export type CvContent = z.infer<typeof CvContent>;
type CvPosition = z.infer<typeof Position>;
type CvAchievement = z.infer<typeof Achievement>;

// Building ------------------------------------------------------------------------------------------------------------

const hasText = (value: string | null | undefined): boolean => typeof value === 'string' && value.trim() !== '';

/**
 * The translatable fields of `record` whose original still has text. A translation only stands in for its original:
 * once the owner clears a text (say, to take something off the CV), its translations leave the public CV too.
 */
function withOriginal<F extends string>(record: { readonly [K in F]?: string | null }, fields: readonly F[]): F[] {
  return fields.filter((field) => hasText(record[field]));
}

/** What a job or achievement shows: its CV text as a whole when it has one, else its own texts. Never a mix. */
function shownText(row: { readonly title: string; readonly description: string | null; readonly translations: unknown; readonly cvText: unknown }, fields: readonly ('title' | 'description')[]) {
  const cvText = readCvText(row.cvText);
  const { title, description, translations: stored } = cvText ?? row;
  return { usesCvText: cvText !== null, title, description, translations: readFieldTranslations(stored, withOriginal({ title, description }, fields)) };
}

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

async function draftPositions(db: Db, accountId: string, show: { readonly achievements: boolean; readonly art: boolean }): Promise<CvPosition[]> {
  const jobs = await db
    .select({
      id: positions.id,
      title: positions.title,
      company: positions.company,
      startDate: positions.startDate,
      endDate: positions.endDate,
      description: positions.description,
      translations: positions.translations,
      cvText: positions.cvText,
    })
    .from(positions)
    .where(and(eq(positions.accountId, accountId), eq(positions.cvShown, true)))
    .orderBy(desc(positions.startDate), asc(positions.id));
  const achievements = show.achievements
    ? await db
        .select({
          id: positionAchievements.id,
          positionId: positionAchievements.positionId,
          kind: positionAchievements.kind,
          title: positionAchievements.title,
          description: positionAchievements.description,
          achievedOn: positionAchievements.achievedOn,
          translations: positionAchievements.translations,
          cvText: positionAchievements.cvText,
        })
        .from(positionAchievements)
        .where(and(eq(positionAchievements.accountId, accountId), eq(positionAchievements.cvShown, true)))
        .orderBy(asc(positionAchievements.achievedOn), asc(positionAchievements.id))
    : [];
  const pictures = show.art ? await picturesOfPositions(db, accountId) : new Map<string, string>();
  return jobs.map((job) => {
    const pictureId = pictures.get(job.id);
    const own = achievements
      .filter((a) => a.positionId === job.id)
      .map((a): CvAchievement => ({ id: a.id, kind: a.kind, achievedOn: a.achievedOn, ...shownText(a, ACHIEVEMENT_TRANSLATED_FIELDS) }));
    return {
      id: job.id,
      company: job.company,
      startDate: job.startDate,
      endDate: job.endDate,
      ...shownText(job, POSITION_TRANSLATED_FIELDS),
      ...(show.achievements ? { achievements: own } : {}),
      ...(pictureId ? { pictureId } : {}),
    };
  });
}

/** The CV an account's data makes right now, public or not; null without a profile. For its owner to review. */
export async function draftCv(db: Db, accountId: string): Promise<CvContent | null> {
  const [profile] = await db
    .select({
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
      theme: profiles.cvTheme,
      indexable: profiles.cvIndexable,
    })
    .from(profiles)
    .where(eq(profiles.accountId, accountId));
  if (!profile) return null;
  const draft: Record<string, unknown> = { slug: profile.slug, displayName: profile.displayName, theme: profile.theme, indexable: profile.indexable };
  if (profile.showBio) {
    draft.about = {
      headline: profile.headline,
      bio: profile.bio,
      headlineTranslations: hasText(profile.headline) ? readTranslations(profile.headlineTranslations) : null,
      bioTranslations: hasText(profile.bio) ? readTranslations(profile.bioTranslations) : null,
    };
  }
  if (profile.showPositions) draft.positions = await draftPositions(db, accountId, { achievements: profile.showAchievements, art: profile.showArt });
  if (profile.showSkills) {
    const rows = await db
      .select({ id: skills.id, name: skills.name, level: skills.level, translations: skills.translations })
      .from(skills)
      .where(eq(skills.accountId, accountId))
      .orderBy(desc(skills.level), asc(skills.name), asc(skills.id));
    draft.skills = rows.map((s) => ({ ...s, translations: readFieldTranslations(s.translations, withOriginal(s, SKILL_TRANSLATED_FIELDS)) }));
  }
  if (profile.showCertifications) {
    const rows = await db
      .select({ id: certifications.id, name: certifications.name, issuer: certifications.issuer, issuedOn: certifications.issuedOn, translations: certifications.translations })
      .from(certifications)
      .where(eq(certifications.accountId, accountId))
      .orderBy(desc(certifications.issuedOn), asc(certifications.id));
    draft.certifications = rows.map((c) => ({ ...c, translations: readFieldTranslations(c.translations, withOriginal(c, CERTIFICATION_TRANSLATED_FIELDS)) }));
  }
  return CvContent.parse(draft);
}

// Removing ------------------------------------------------------------------------------------------------------------

/** `approved`, unless the same thing is now empty. A changed value keeps the approved one. */
const unlessCleared = (approved: string | null, now: string | null): string | null => (hasText(now) ? approved : null);

function keptTranslations(approved: Translations | null, now: Translations | null): Translations | null {
  const kept: { en?: string; 'zh-CN'?: string } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const value = approved?.[locale];
    if (value !== undefined && now?.[locale] !== undefined) kept[locale] = value;
  }
  return Object.keys(kept).length > 0 ? kept : null;
}

function keptFieldTranslations<F extends string>(approved: FieldTranslations<F> | null, now: FieldTranslations<F> | null, fields: readonly F[]): FieldTranslations<F> | null {
  const kept: { [locale: string]: { [field: string]: string } } = {};
  for (const locale of TRANSLATION_LOCALES) {
    for (const field of fields) {
      const value = approved?.[locale]?.[field];
      if (value !== undefined && now?.[locale]?.[field] !== undefined) kept[locale] = { ...kept[locale], [field]: value };
    }
  }
  return readFieldTranslations(kept, fields);
}

/** The same item, with no CV text taken away since: its own texts being there does not keep the CV text. */
const stillShown = (approved: { readonly usesCvText?: boolean }, now: { readonly usesCvText?: boolean }): boolean => !(approved.usesCvText === true && now.usesCvText === false);

/** The approved items still there now, each cut down by `keep`; undefined when the whole list is gone. */
function keptItems<T extends { readonly id: string; readonly usesCvText?: boolean }>(approved: readonly T[] | undefined, now: readonly T[] | undefined, keep: (approved: T, now: T) => T): T[] | undefined {
  if (!approved || !now) return undefined;
  const byId = new Map(now.map((item) => [item.id, item]));
  return approved.flatMap((item) => {
    const current = byId.get(item.id);
    return current && stillShown(item, current) ? [keep(item, current)] : [];
  });
}

function keptTitled<T extends z.infer<typeof titled>>(approved: T, now: T): T {
  const description = unlessCleared(approved.description, now.description);
  const fields = withOriginal({ title: approved.title, description }, POSITION_TRANSLATED_FIELDS);
  return { ...approved, description, translations: keptFieldTranslations(approved.translations, now.translations, fields) };
}

/**
 * The approved CV without what its owner took away since: a section switched off, an item hidden, deleted or moved
 * to another job, a text, date or translation cleared, an item's CV text dropped, a picture redrawn. Only ever removes: everything else is as
 * approved, so an addition or a rewording waits for the next approval. `now` is the current draft.
 */
export function withoutRemoved(approved: CvContent, now: CvContent): CvContent {
  const about = approved.about && now.about ? { approved: approved.about, now: now.about } : null;
  const headline = about ? unlessCleared(about.approved.headline, about.now.headline) : null;
  const bio = about ? unlessCleared(about.approved.bio, about.now.bio) : null;
  return CvContent.parse({
    ...approved,
    displayName: unlessCleared(approved.displayName, now.displayName),
    indexable: approved.indexable && now.indexable,
    about: about
      ? {
          headline,
          bio,
          headlineTranslations: hasText(headline) ? keptTranslations(about.approved.headlineTranslations, about.now.headlineTranslations) : null,
          bioTranslations: hasText(bio) ? keptTranslations(about.approved.bioTranslations, about.now.bioTranslations) : null,
        }
      : undefined,
    positions: keptItems(approved.positions, now.positions, (job, current) => ({
      ...keptTitled(job, current),
      pictureId: job.pictureId === current.pictureId ? job.pictureId : undefined,
      achievements: keptItems(job.achievements, current.achievements, (a, b) => ({ ...keptTitled(a, b), achievedOn: unlessCleared(a.achievedOn, b.achievedOn) })),
    })),
    skills: keptItems(approved.skills, now.skills, (s, current) => ({ ...s, translations: keptFieldTranslations(s.translations, current.translations, SKILL_TRANSLATED_FIELDS) })),
    certifications: keptItems(approved.certifications, now.certifications, (c, current) => {
      const issuer = unlessCleared(c.issuer, current.issuer);
      const fields = withOriginal({ name: c.name, issuer }, CERTIFICATION_TRANSLATED_FIELDS);
      return { ...c, issuer, issuedOn: unlessCleared(c.issuedOn, current.issuedOn), translations: keptFieldTranslations(c.translations, current.translations, fields) };
    }),
  });
}

// Showing -------------------------------------------------------------------------------------------------------------

/** The CV as the page reads it: no ids, and each picture as a URL made by `pictureUrl`. */
export function toPublicCv(content: CvContent, pictureUrl: (pictureId: string) => string) {
  const { about, positions: jobs, skills: shownSkills, certifications: shownCertifications, ...base } = content;
  const hero = jobs?.find((job) => job.pictureId)?.pictureId;
  return {
    ...base,
    ...about,
    ...(jobs
      ? {
          positions: jobs.map(({ id: _id, usesCvText: _usesCvText, pictureId, achievements, ...job }) => ({
            ...job,
            ...(achievements ? { achievements: achievements.map(({ id: _achievementId, usesCvText: _achievementCvText, ...a }) => a) } : {}),
            ...(pictureId ? { pictureUrl: pictureUrl(pictureId) } : {}),
          })),
        }
      : {}),
    ...(shownSkills ? { skills: shownSkills.map(({ id: _id, ...s }) => s) } : {}),
    ...(shownCertifications ? { certifications: shownCertifications.map(({ id: _id, ...c }) => c) } : {}),
    /** The newest drawn picture of a job shown, for the page's preview image. */
    ...(hero ? { heroUrl: pictureUrl(hero) } : {}),
  };
}
export type PublicCv = ReturnType<typeof toPublicCv> & { readonly headline?: string | null };
