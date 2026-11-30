import { accounts, CV_THEMES, profiles, readTranslations, type Translations } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { isUniqueViolation } from '../database-errors';
import { HttpError } from '../http-error';
import { approvedSlug, changeCv } from '../public/cv-review';
import type { CareerContext } from './career-context';
import { isReservedSlug, slugCandidates } from './profile-slug';
import type { ProfileUpdate } from './schemas';
import { mergeTranslations } from './translations-merge';

export interface Profile {
  readonly slug: string;
  readonly displayName: string | null;
  readonly headline: string | null;
  readonly bio: string | null;
  /** The headline and bio in other languages, for the public CV; null when there is none. */
  readonly headlineTranslations: Translations | null;
  readonly bioTranslations: Translations | null;
  readonly cvPublic: boolean;
  readonly showPositions: boolean;
  readonly showSkills: boolean;
  readonly showCertifications: boolean;
  readonly showBio: boolean;
  readonly showAchievements: boolean;
  readonly showArt: boolean;
  readonly cvTheme: CvTheme;
  readonly cvIndexable: boolean;
  readonly updatedAt: Date;
}

const columns = {
  slug: profiles.slug,
  displayName: profiles.displayName,
  headline: profiles.headline,
  bio: profiles.bio,
  headlineTranslations: profiles.headlineTranslations,
  bioTranslations: profiles.bioTranslations,
  cvPublic: profiles.cvPublic,
  showPositions: profiles.showPositions,
  showSkills: profiles.showSkills,
  showCertifications: profiles.showCertifications,
  showBio: profiles.showBio,
  showAchievements: profiles.showAchievements,
  showArt: profiles.showArt,
  cvTheme: profiles.cvTheme,
  cvIndexable: profiles.cvIndexable,
  updatedAt: profiles.updatedAt,
};

export type CvTheme = (typeof CV_THEMES)[number];
type ProfileRow = Omit<Profile, 'cvTheme' | 'headlineTranslations' | 'bioTranslations'> & {
  readonly cvTheme: string;
  readonly headlineTranslations: unknown;
  readonly bioTranslations: unknown;
};
/** The theme column is checked by the database; anything else reads as the default. Translations are read defensively. */
const asProfile = (row: ProfileRow): Profile => ({
  ...row,
  headlineTranslations: readTranslations(row.headlineTranslations),
  bioTranslations: readTranslations(row.bioTranslations),
  cvTheme: CV_THEMES.find((theme) => theme === row.cvTheme) ?? 'paper',
});

async function findProfile({ db, accountId }: CareerContext): Promise<Profile | null> {
  const [row] = await db.select(columns).from(profiles).where(eq(profiles.accountId, accountId));
  return row ? asProfile(row) : null;
}

/**
 * The account's profile, made on the first call: display name from the account, slug from that name (see
 * profile-slug.ts). A concurrent first call is harmless: whichever insert wins, both answer the same row.
 */
export async function getOrCreateProfile(ctx: CareerContext): Promise<Profile> {
  const existing = await findProfile(ctx);
  if (existing) return existing;
  const [account] = await ctx.db.select({ name: accounts.name }).from(accounts).where(eq(accounts.id, ctx.accountId));
  const name = account?.name ?? null;
  const now = new Date();
  for (const slug of slugCandidates(name)) {
    // Conflicts on either the account (made meanwhile) or the slug (taken) insert nothing.
    const inserted = await ctx.db
      .insert(profiles)
      .values({ accountId: ctx.accountId, slug, displayName: name, createdAt: now, updatedAt: now })
      .onConflictDoNothing()
      .returning(columns);
    const made = inserted[0] ? asProfile(inserted[0]) : await findProfile(ctx);
    if (made) return made;
  }
  throw new Error('no free profile slug');
}

/**
 * Changes the given fields; 400 `slug-reserved`, 409 `slug-taken` when the new slug cannot be had, 409
 * `cv-not-approved` when the CV is turned on before its owner approved one for this address.
 */
export async function updateProfile(outer: CareerContext, patch: ProfileUpdate): Promise<Profile> {
  if (patch.slug !== undefined && isReservedSlug(patch.slug)) throw new HttpError(400, 'slug-reserved');
  await getOrCreateProfile(outer);
  const { headlineTranslations, bioTranslations, ...fields } = patch;
  try {
    return await changeCv(outer, async (ctx) => {
      const current = await getOrCreateProfile(ctx);
      if (patch.cvPublic === true && !current.cvPublic && (await approvedSlug(ctx.db, ctx.accountId)) !== (patch.slug ?? current.slug)) {
        throw new HttpError(409, 'cv-not-approved');
      }
      // Translations merge into what is stored, language by language.
      const translations = {
        ...(headlineTranslations === undefined ? {} : { headlineTranslations: mergeTranslations(current.headlineTranslations, headlineTranslations) }),
        ...(bioTranslations === undefined ? {} : { bioTranslations: mergeTranslations(current.bioTranslations, bioTranslations) }),
      };
      const [row] = await ctx.db
        .update(profiles)
        .set({ ...fields, ...translations, updatedAt: new Date() })
        .where(eq(profiles.accountId, ctx.accountId))
        .returning(columns);
      if (!row) throw new Error('profile vanished during update');
      return asProfile(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'slug-taken');
    throw error;
  }
}
