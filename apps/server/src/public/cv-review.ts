/**
 * The owner's review of their CV: the current draft with its findings, the approval that freezes it, and the removals
 * that cut the approved CV down. Approving goes only through the web session (cv-review-routes.ts); a write from
 * anywhere else, MCP included, changes the draft and can only take things off what is approved.
 */
import { createHash } from 'node:crypto';
import { cvReviews, profiles, type Db } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { HttpError } from '../http-error';
import { checkCv, type CvFinding } from './cv-check';
import { CvContent, draftCv, toPublicCv, withoutRemoved, type PublicCv } from './cv-content';

export interface CvReview {
  /** The draft exactly as the public would see it once approved. */
  readonly cv: PublicCv;
  /** Names this draft's content: an approval must carry it, so nobody approves something they did not see. */
  readonly version: string;
  readonly findings: readonly CvFinding[];
  readonly bannedTerms: readonly string[];
  /** Some version is approved; its time is `approvedAt`. */
  readonly approved: boolean;
  readonly approvedAt: Date | null;
  /** The draft is what is approved. */
  readonly upToDate: boolean;
  /** The page's switch; `live` is whether anyone can open the approved CV now. */
  readonly cvPublic: boolean;
  readonly live: boolean;
}

const versionOf = (content: CvContent): string => createHash('sha256').update(JSON.stringify(content)).digest('hex');

/** An approved value of an unknown shape counts as no approval. */
function readApproved(value: unknown): CvContent | null {
  const parsed = CvContent.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The account's review row, made if missing and locked until the transaction `tx` ends. */
async function lockReview(tx: Db, accountId: string): Promise<typeof cvReviews.$inferSelect> {
  await tx.insert(cvReviews).values({ accountId }).onConflictDoNothing();
  const [row] = await tx.select().from(cvReviews).where(eq(cvReviews.accountId, accountId)).for('update');
  if (!row) throw new Error('cv review vanished');
  return row;
}

async function requireDraft(db: Db, accountId: string): Promise<CvContent> {
  const draft = await draftCv(db, accountId);
  if (!draft) throw new HttpError(404, 'not-found');
  return draft;
}

/** The address of the approved CV; null when nothing is approved. */
export async function approvedSlug(db: Db, accountId: string): Promise<string | null> {
  const [row] = await db.select({ approved: cvReviews.approved }).from(cvReviews).where(eq(cvReviews.accountId, accountId));
  return readApproved(row?.approved)?.slug ?? null;
}

/** The review of the account's current draft; the account must have a profile. */
export async function getReview(db: Db, accountId: string): Promise<CvReview> {
  const draft = await requireDraft(db, accountId);
  const [row] = await db.select().from(cvReviews).where(eq(cvReviews.accountId, accountId));
  const [profile] = await db.select({ cvPublic: profiles.cvPublic }).from(profiles).where(eq(profiles.accountId, accountId));
  const approved = readApproved(row?.approved);
  const bannedTerms = row?.bannedTerms ?? [];
  return {
    // The owner sees their own pictures: the public address may not serve them yet.
    cv: toPublicCv(draft, (id) => `/api/art/files/${id}`),
    version: versionOf(draft),
    findings: checkCv(draft, bannedTerms),
    bannedTerms,
    approved: approved !== null,
    approvedAt: approved ? (row?.approvedAt ?? null) : null,
    upToDate: approved !== null && versionOf(approved) === versionOf(draft),
    cvPublic: profile?.cvPublic === true,
    live: profile?.cvPublic === true && approved?.slug === draft.slug,
  };
}

/**
 * Approves the draft named by `version`. 409 `cv-changed` when the draft is another one by now, `cv-blocked` while a
 * finding must be fixed, `cv-unconfirmed` while one is neither fixed nor in `confirmed`.
 */
export async function approveCv(db: Db, accountId: string, input: { readonly version: string; readonly confirmed: readonly string[] }, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const { bannedTerms } = await lockReview(tx, accountId);
    const draft = await requireDraft(tx, accountId);
    if (versionOf(draft) !== input.version) throw new HttpError(409, 'cv-changed');
    const findings = checkCv(draft, bannedTerms);
    if (findings.some((f) => f.level === 'block')) throw new HttpError(409, 'cv-blocked');
    const confirmed = new Set(input.confirmed);
    if (findings.some((f) => !confirmed.has(f.id))) throw new HttpError(409, 'cv-unconfirmed');
    await tx.update(cvReviews).set({ approved: draft, approvedAt: now }).where(eq(cvReviews.accountId, accountId));
  });
}

/** Replaces the banned terms. An approved CV that holds one now loses its approval, so it stops being shown. */
export async function setBannedTerms(db: Db, accountId: string, bannedTerms: readonly string[]): Promise<void> {
  await db.transaction(async (tx) => {
    const approved = readApproved((await lockReview(tx, accountId)).approved);
    const withdrawn = approved !== null && checkCv(approved, bannedTerms).some((f) => f.rule === 'banned');
    await tx
      .update(cvReviews)
      .set({ bannedTerms, ...(withdrawn ? { approved: null, approvedAt: null } : {}) })
      .where(eq(cvReviews.accountId, accountId));
  });
}

/**
 * Runs `write`, which may take something off the CV, and cuts what it removed out of the approved CV for good, so
 * putting it back needs a new approval. All in one transaction that first locks the account's review: a removal never
 * commits without its cut, and no other write, merge or approval of the account runs in between. `write` must use
 * only the context it is given, reads included.
 */
export async function changeCv<C extends { readonly db: Db; readonly accountId: string }, T>(ctx: C, write: (locked: C) => Promise<T>): Promise<T> {
  const { accountId } = ctx;
  return ctx.db.transaction(async (tx) => {
    const approved = readApproved((await lockReview(tx, accountId)).approved);
    const result = await write({ ...ctx, db: tx });
    const now = approved ? await draftCv(tx, accountId) : null;
    if (approved && now) {
      // An approval covers one address: changing it, even back again, needs a new one.
      const kept = approved.slug === now.slug ? withoutRemoved(approved, now) : null;
      if (kept === null) await tx.update(cvReviews).set({ approved: null, approvedAt: null }).where(eq(cvReviews.accountId, accountId));
      else if (versionOf(kept) !== versionOf(approved)) await tx.update(cvReviews).set({ approved: kept }).where(eq(cvReviews.accountId, accountId));
    }
    return result;
  });
}
