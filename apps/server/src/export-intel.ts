/**
 * Writes every piece of security news of one account to a JSON file, with its text opened, for the move of the news
 * into Chat (docs/intel.md, "Chuyển sang Chat"). Uses the production env like the server; prints counts only, never a
 * text. The file is created with mode 0600 and must be deleted once Chat imported it.
 *
 *   node apps/server/dist/export-intel.mjs --account <account uuid> --out <file>
 *
 * An item whose text no longer opens is left out and counted.
 */
import { writeFileSync } from 'node:fs';
import { TextCipher } from '@hanhtrinh/crypto';
import { intelItems, openPglite, openPostgres } from '@hanhtrinh/db';
import { asc, eq } from 'drizzle-orm';
import { sealedRowId } from './career/career-context';
import { openText } from './career/private-text';
import { DEV_PGLITE_DIR, loadConfig } from './config';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const accountId = argument('account');
const out = argument('out');
if (!accountId || !/^[0-9a-f-]{36}$/.test(accountId) || !out) {
  console.error('usage: export-intel --account <account uuid> --out <file>');
  process.exit(2);
}
const config = loadConfig();
const database = config.databaseUrl ? await openPostgres(config.databaseUrl, { migrate: false }) : await openPglite(DEV_PGLITE_DIR);
try {
  const texts = new TextCipher(config.moneyKeys);
  const ctx = { accountId, texts };
  const rows = await database.db.select().from(intelItems).where(eq(intelItems.accountId, accountId)).orderBy(asc(intelItems.firstSeenAt));
  let unreadable = 0;
  const items = [];
  for (const row of rows) {
    const opened = openText(ctx, { table: 'intel_items', column: 'text', row: sealedRowId(row.id) }, row.text);
    if (opened === 'unreadable') {
      unreadable += 1;
      continue;
    }
    items.push({
      key: row.itemKey,
      category: row.category,
      band: row.band,
      trust: row.trust,
      score: row.score,
      text: opened.text,
      cves: row.cves,
      entities: row.entities,
      linkHosts: row.linkHosts,
      chatCount: row.chatCount,
      firstSeenAt: row.firstSeenAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
      notifiedAt: row.notifiedAt?.toISOString() ?? null,
    });
  }
  writeFileSync(out, `${JSON.stringify({ version: 1, items })}\n`, { mode: 0o600, flag: 'wx' });
  console.log(`exported ${items.length}, unreadable ${unreadable}`);
} finally {
  await database.close();
}
