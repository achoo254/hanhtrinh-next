/**
 * The public CV (`/@slug`): the one place that reads an account's data for someone who is not that account. It shows
 * only what the owner approved (cv-review.ts), less what they removed since (cv-content.ts), at the address they
 * approved it for, and nothing at all unless the CV is on.
 */
import { artJobs, cvReviews, profiles, type Db } from '@hanhtrinh/db';
import { and, eq, isNotNull } from 'drizzle-orm';
import { CvContent, draftCv, toPublicCv, withoutRemoved, type PublicCv } from './cv-content';

export type { PublicCv } from './cv-content';

export const publicArtUrl = (slug: string, jobId: string): string => `/api/public/${encodeURIComponent(slug)}/art/${jobId}`;

/** What anyone may see at a slug, with its account; null when no approved CV is public there. */
async function publicContent(db: Db, slug: string): Promise<{ readonly accountId: string; readonly content: CvContent } | null> {
  const [row] = await db
    .select({ accountId: profiles.accountId, approved: cvReviews.approved })
    .from(profiles)
    .innerJoin(cvReviews, eq(cvReviews.accountId, profiles.accountId))
    .where(and(eq(profiles.slug, slug), eq(profiles.cvPublic, true), isNotNull(cvReviews.approved)));
  if (!row) return null;
  // An approved value of an unknown shape is not shown: the owner approves again.
  const approved = CvContent.safeParse(row.approved);
  if (!approved.success || approved.data.slug !== slug) return null;
  const now = await draftCv(db, row.accountId);
  return now ? { accountId: row.accountId, content: withoutRemoved(approved.data, now) } : null;
}

/** The public CV of a slug; null when no CV is public at that address. */
export async function publicCv(db: Db, slug: string): Promise<PublicCv | null> {
  const shown = await publicContent(db, slug);
  return shown ? toPublicCv(shown.content, (id) => publicArtUrl(slug, id)) : null;
}

/** A picture the public CV shows right now (the account id and media type to serve it); null for any other. */
export async function publicPicture(db: Db, slug: string, jobId: string): Promise<{ accountId: string; mediaType: string } | null> {
  const shown = await publicContent(db, slug);
  if (!shown?.content.positions?.some((job) => job.pictureId === jobId)) return null;
  const [row] = await db
    .select({ mime: artJobs.resultMime })
    .from(artJobs)
    .where(and(eq(artJobs.id, jobId), eq(artJobs.accountId, shown.accountId), eq(artJobs.kind, 'image'), eq(artJobs.status, 'done'), isNotNull(artJobs.positionId)));
  return row?.mime ? { accountId: shown.accountId, mediaType: row.mime } : null;
}
