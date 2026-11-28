import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import * as schema from './schema';

/**
 * Deleting an account (the IdP's account-deleted notice) relies on every table that references `accounts` doing so
 * with ON DELETE CASCADE: a table added with the default (NO ACTION) would make the deletion fail and the IdP retry
 * forever, and `set null` would leave orphaned rows behind.
 */
describe('foreign keys to accounts', () => {
  const tables: PgTable[] = Object.values<unknown>(schema).filter((value): value is PgTable => value instanceof PgTable);
  const referencing = tables.flatMap((table) => {
    const config = getTableConfig(table);
    return config.foreignKeys
      .filter((fk) => getTableConfig(fk.reference().foreignTable).name === 'accounts')
      .map((fk) => ({ table: config.name, onDelete: fk.onDelete }));
  });

  it('exist (the check below is not vacuous)', () => {
    expect(referencing.length).toBeGreaterThan(0);
  });

  it.each(referencing)('$table cascades on delete', ({ onDelete }) => {
    expect(onDelete).toBe('cascade');
  });

  it('come from every table but accounts itself, so all data of an account goes with it', () => {
    const owned = new Set(referencing.map(({ table }) => table));
    const all = tables.map((table) => getTableConfig(table).name).filter((name) => name !== 'accounts');
    expect(all.filter((name) => !owned.has(name))).toEqual([]);
  });
});
