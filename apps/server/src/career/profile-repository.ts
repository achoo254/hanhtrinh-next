import { accounts, CV_THEMES, profiles } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { isUniqueViolation } from '../database-errors';
import { HttpError } from '../http-error';
import type { CareerContext } from './career-context';
import { isReservedSlug, slugCandidates } from './profile-slug';
import type { ProfileUpdate } from './schemas';

export interface Profile {
  readonly slug: string;
  readonly displayName: string | null;
  readonly headline: string | null;
  readonly bio: string | null;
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
type ProfileRow = Omit<Profile, 'cvTheme'> & { readonly cvTheme: string };
/** The theme column is checked by the database; anything else reads as the default. */
const asProfile = (row: ProfileRow): Profile => ({ ...row, cvTheme: CV_THEMES.find((theme) => theme === row.cvTheme) ?? 'paper' });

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
  await getOrCreateProfile(ctx);
  if (patch.slug !== undefined && isReservedSlug(patch.slug)) throw new HttpError(400, 'slug-reserved');
  try {
    const [row] = await ctx.db
      .update(profiles)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(profiles.accountId, ctx.accountId))
      .returning(columns);
    if (!row) throw new Error('profile vanished during update');
    return asProfile(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'slug-taken');
    throw error;
  }
}
