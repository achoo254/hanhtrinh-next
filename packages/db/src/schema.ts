import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** A hoandat.com account that signed in here, known only by the IdP's subject. */
export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** `sub` of the ID token from auth.hoandat.com: the account's identity. */
  sub: text('sub').notNull().unique(),
  /**
   * Display name, picture URL (https only) and email from the IdP's userinfo, refreshed at every sign-in and shown
   * only to the person (header account menu, greeting). Null until the first sign-in that returned them.
   */
  name: text('name'),
  picture: text('picture'),
  email: text('email'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

/** Web sessions: the id is the sha256 of the cookie token, so a database leak hands out no live session. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_account_idx').on(t.accountId)],
);
