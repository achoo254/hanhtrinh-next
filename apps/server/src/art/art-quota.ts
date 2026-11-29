/**
 * How much a person may ask for. Pictures and clips drawn on the owner's PC have a quota (MONTHLY_IMAGE_LIMIT a
 * Vietnamese calendar month, YEARLY_CLIP_LIMIT a year). Pictures drawn with the person's own key cost them, not the
 * app: no quota, only a rate limit against a runaway loop. Uploads count nowhere.
 */
import { artJobs, type Db } from '@hanhtrinh/db';
import { and, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import { saigonToday } from '../career/goal-progress';
import { HttpError } from '../http-error';
import { MONTHLY_IMAGE_LIMIT, YEARLY_CLIP_LIMIT, type ArtKind } from './art-store';

/** Vietnam is UTC+7 all year (no daylight saving). */
const SAIGON_OFFSET_MS = 7 * 60 * 60_000;
/** Pictures with the person's own key per hour: far above what anyone asks for by hand. */
export const OWN_KEY_IMAGES_PER_HOUR = 30;

function saigonParts(now: Date): { year: number; month: number } {
  const [year, month] = saigonToday(now).split('-').map(Number);
  return { year: year ?? 1970, month: month ?? 1 };
}

export function saigonMonthStart(now: Date, monthsAhead = 0): Date {
  const { year, month } = saigonParts(now);
  return new Date(Date.UTC(year, month - 1 + monthsAhead, 1) - SAIGON_OFFSET_MS);
}

export function saigonYearStart(now: Date, yearsAhead = 0): Date {
  return new Date(Date.UTC(saigonParts(now).year + yearsAhead, 0, 1) - SAIGON_OFFSET_MS);
}

/** PC jobs of the kind created since `since` that count against the quota. */
export async function pcJobsSince(db: Db, accountId: string, kind: ArtKind, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(artJobs)
    .where(and(eq(artJobs.accountId, accountId), eq(artJobs.engine, 'pc'), eq(artJobs.kind, kind), gte(artJobs.createdAt, since), ne(artJobs.status, 'failed')));
  return row?.n ?? 0;
}

export interface PcQuota {
  readonly imagesThisMonth: number;
  readonly imageLimit: number;
  readonly imagesResetAt: Date;
  readonly clipsThisYear: number;
  readonly clipLimit: number;
  readonly clipsResetAt: Date;
}

export async function pcQuota(db: Db, accountId: string, now: Date): Promise<PcQuota> {
  return {
    imagesThisMonth: await pcJobsSince(db, accountId, 'image', saigonMonthStart(now)),
    imageLimit: MONTHLY_IMAGE_LIMIT,
    imagesResetAt: saigonMonthStart(now, 1),
    clipsThisYear: await pcJobsSince(db, accountId, 'clip', saigonYearStart(now)),
    clipLimit: YEARLY_CLIP_LIMIT,
    clipsResetAt: saigonYearStart(now, 1),
  };
}

/** Throws 429 `art-quota` when a PC picture or clip of `kind` would go over the quota. */
export async function checkPcQuota(db: Db, accountId: string, kind: ArtKind, now: Date): Promise<void> {
  if (kind === 'image') {
    if ((await pcJobsSince(db, accountId, 'image', saigonMonthStart(now))) >= MONTHLY_IMAGE_LIMIT) {
      throw new HttpError(429, 'art-quota', { limit: MONTHLY_IMAGE_LIMIT, resetAt: saigonMonthStart(now, 1).toISOString() });
    }
  } else if ((await pcJobsSince(db, accountId, 'clip', saigonYearStart(now))) >= YEARLY_CLIP_LIMIT) {
    throw new HttpError(429, 'art-quota', { limit: YEARLY_CLIP_LIMIT, resetAt: saigonYearStart(now, 1).toISOString() });
  }
}

/** Throws 429 `art-rate-limited` past OWN_KEY_IMAGES_PER_HOUR pictures with the person's own key (failed ones too). */
export async function checkOwnKeyRate(db: Db, accountId: string, now: Date): Promise<void> {
  const since = new Date(now.getTime() - 60 * 60_000);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(artJobs)
    .where(and(eq(artJobs.accountId, accountId), inArray(artJobs.engine, ['openai', 'gemini']), gte(artJobs.createdAt, since)));
  if ((row?.n ?? 0) >= OWN_KEY_IMAGES_PER_HOUR) {
    throw new HttpError(429, 'art-rate-limited', { limit: OWN_KEY_IMAGES_PER_HOUR, retryAt: new Date(now.getTime() + 60 * 60_000).toISOString() });
  }
}
