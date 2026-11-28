import { lt, lte, or } from 'drizzle-orm';
import type { Db } from './client';
import { sessions } from './schema';

/** A session lasts at most this long, and ends after this long unused. */
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Deletes the sessions the privacy page promises to delete: expired ones and those unused for SESSION_IDLE_MS.
 * Returns how many went.
 */
export async function purgeExpiredSessions(db: Db, now: Date): Promise<number> {
  const gone = await db
    .delete(sessions)
    .where(or(lte(sessions.expiresAt, now), lt(sessions.lastSeenAt, new Date(now.getTime() - SESSION_IDLE_MS))))
    .returning({ id: sessions.id });
  return gone.length;
}
