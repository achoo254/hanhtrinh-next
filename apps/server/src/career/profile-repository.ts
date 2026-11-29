import { accounts, CV_THEMES, profiles, readTranslations, TRANSLATION_LOCALES, type TranslationLocale, type Translations } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { isUniqueViolation } from '../database-errors';
import { HttpError } from '../http-error';
import type { CareerContext } from './career-context';
import { isReservedSlug, slugCandidates } from './profile-slug';
import type { ProfileUpdate, TranslationsPatch } from './schemas';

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

/** `current` with `patch` applied: a language given as text is set, as null removed, left out kept; null clears all. */
export function mergeTranslations(current: Translations | null, patch: TranslationsPatch): Translations | null {
  if (patch === null) return null;
  const merged: { [L in TranslationLocale]?: string } = {};
  for (const locale of TRANSLATION_LOCALES) {
    const next = patch[locale] === undefined ? current?.[locale] : patch[locale];
    if (typeof next === 'string') merged[locale] = next;
  }
  return Object.keys(merged).length > 0 ? merged : null;
}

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

/** Changes the given fields; 400 `slug-reserved`, 409 `slug-taken` when the new slug cannot be had. */
export async function updateProfile(ctx: CareerContext, patch: ProfileUpdate): Promise<Profile> {
  const current = await getOrCreateProfile(ctx);
  if (patch.slug !== undefined && isReservedSlug(patch.slug)) throw new HttpError(400, 'slug-reserved');
  // Translations merge into what is stored, language by language. Read then write: a profile has one owner, so two
  // edits racing on it lose at most that owner's own concurrent change.
  const { headlineTranslations, bioTranslations, ...fields } = patch;
  const translations = {
    ...(headlineTranslations === undefined ? {} : { headlineTranslations: mergeTranslations(current.headlineTranslations, headlineTranslations) }),
    ...(bioTranslations === undefined ? {} : { bioTranslations: mergeTranslations(current.bioTranslations, bioTranslations) }),
  };
  try {
    const [row] = await ctx.db
      .update(profiles)
      .set({ ...fields, ...translations, updatedAt: new Date() })
      .where(eq(profiles.accountId, ctx.accountId))
      .returning(columns);
    if (!row) throw new Error('profile vanished during update');
    return asProfile(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'slug-taken');
    throw error;
  }
}
