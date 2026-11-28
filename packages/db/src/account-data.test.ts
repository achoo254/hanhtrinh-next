import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteAccountData } from './account-data';
import { openPglite, type DbHandle } from './client';
import { purgeExpiredSessions, SESSION_ABSOLUTE_MS, SESSION_IDLE_MS } from './retention';
import { accounts, sessions } from './schema';

let handle: DbHandle;

beforeAll(async () => {
  // The real migrations, on an in-memory Postgres.
  handle = await openPglite();
});
afterAll(async () => {
  await handle.close();
});

async function account(sub: string): Promise<string> {
  const [row] = await handle.db.insert(accounts).values({ sub, createdAt: new Date() }).returning({ id: accounts.id });
  if (!row) throw new Error('no account row');
  return row.id;
}

async function session(id: string, accountId: string, lastSeenAt: Date, expiresAt: Date): Promise<void> {
  await handle.db.insert(sessions).values({ id, accountId, createdAt: lastSeenAt, lastSeenAt, expiresAt });
}

describe('deleteAccountData', () => {
  it('deletes the account and, by cascade, its sessions; other accounts keep theirs', async () => {
    const now = new Date();
    const leaver = await account('leaver');
    const stays = await account('stays');
    await session('s-leaver', leaver, now, new Date(now.getTime() + SESSION_ABSOLUTE_MS));
    await session('s-stays', stays, now, new Date(now.getTime() + SESSION_ABSOLUTE_MS));

    expect(await deleteAccountData(handle.db, 'leaver')).toEqual({ accountId: leaver });

    expect(await handle.db.select().from(accounts).where(eq(accounts.id, leaver))).toEqual([]);
    expect(await handle.db.select().from(sessions).where(eq(sessions.accountId, leaver))).toEqual([]);
    expect(await handle.db.select({ id: sessions.id }).from(sessions).where(eq(sessions.accountId, stays))).toEqual([{ id: 's-stays' }]);
  });

  it('answers null for a subject that has no account here', async () => {
    expect(await deleteAccountData(handle.db, 'never-signed-in')).toBeNull();
  });
});

describe('purgeExpiredSessions', () => {
  it('deletes expired and long-unused sessions and keeps live ones', async () => {
    const now = new Date();
    const id = await account('purge');
    const later = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
    await session('live', id, now, later);
    await session('expired', id, new Date(now.getTime() - 60_000), new Date(now.getTime() - 1));
    await session('unused', id, new Date(now.getTime() - SESSION_IDLE_MS - 60_000), later);

    expect(await purgeExpiredSessions(handle.db, now)).toBe(2);
    expect(await handle.db.select({ id: sessions.id }).from(sessions).where(eq(sessions.accountId, id))).toEqual([{ id: 'live' }]);
  });
});
