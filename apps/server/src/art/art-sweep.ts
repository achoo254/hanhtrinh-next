import { accounts, artJobs, type Db } from '@hanhtrinh/db';
import { and, eq, inArray } from 'drizzle-orm';
import type { ArtFiles } from './art-files';

/**
 * Deletes files no row names: folders of accounts that are gone, results of jobs that were deleted (their job record
 * was removed, a newer picture replaced them, or a crash came between file and row). Returns how many it removed.
 */
export async function sweepArtFiles(db: Db, files: ArtFiles): Promise<number> {
  let removed = 0;
  for (const accountId of await files.accountIds()) {
    const [account] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId));
    if (!account) {
      await files.removeAccount(accountId);
      removed += 1;
      continue;
    }
    const onDisk = await files.resultIds(accountId);
    if (onDisk.length === 0) continue;
    const kept = new Set(
      (await db.select({ id: artJobs.id }).from(artJobs).where(and(eq(artJobs.accountId, accountId), inArray(artJobs.status, ['done', 'working'])))).map((r) => r.id),
    );
    for (const id of onDisk) {
      if (kept.has(id)) continue;
      await files.remove(files.resultPath(accountId, id));
      removed += 1;
    }
  }
  return removed;
}
