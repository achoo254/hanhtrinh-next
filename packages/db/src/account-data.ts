import { eq } from 'drizzle-orm';
import type { Db } from './client';
import { accounts } from './schema';

export interface DeletedAccount {
  readonly accountId: string;
}

/**
 * Deletes everything stored for an IdP subject, in one transaction: the account row (name, picture, email) and, by
 * cascade, every row that belongs to it (sessions today; each table added later references accounts with
 * `onDelete: 'cascade'`). Nothing is shared between accounts, so nothing is handed over. Null when no account has
 * that `sub` (never signed in here, or already deleted).
 */
export async function deleteAccountData(db: Db, sub: string): Promise<DeletedAccount | null> {
  return db.transaction(async (tx) => {
    const [account] = await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.sub, sub)).for('update');
    if (!account) return null;
    await tx.delete(accounts).where(eq(accounts.id, account.id));
    return { accountId: account.id };
  });
}
