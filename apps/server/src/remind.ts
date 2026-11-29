/**
 * Sends one reminder now, to one account: the dev command of the reminders (docs/reminders.md), for checking the
 * message on a real Telegram without waiting for the end of a quarter. Uses the production env like the server.
 *
 *   node apps/server/dist/remind.mjs --account <account uuid> --period <YYYY-Qn | YYYY-new-year>
 *
 * Runs the same job as the server, so a second run for the same period sends nothing (reminder_sends).
 */
import { openPglite, openPostgres } from '@hanhtrinh/db';
import { DEV_PGLITE_DIR, loadConfig } from './config';
import { APP_NAME } from './mcp/tool-kit';
import { runReminders } from './reminders/reminder-job';
import { newYearPeriod, quarterPeriod, type ReminderPeriod } from './reminders/reminder-periods';
import { createTelegramBot } from './reminders/telegram-bot';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function periodOf(value: string | undefined): ReminderPeriod | null {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(value ?? '');
  if (quarter) return quarterPeriod(Number(quarter[1]), Number(quarter[2]));
  const newYear = /^(\d{4})-new-year$/.exec(value ?? '');
  return newYear ? newYearPeriod(Number(newYear[1])) : null;
}

const accountId = argument('account');
const period = periodOf(argument('period'));
if (!accountId || !/^[0-9a-f-]{36}$/.test(accountId) || !period) {
  console.error('usage: remind --account <account uuid> --period <YYYY-Qn | YYYY-new-year>');
  process.exit(2);
}
const config = loadConfig();
if (!config.telegram) {
  console.error('no TELEGRAM_* in the env: nothing to send with');
  process.exit(1);
}
const database = config.databaseUrl ? await openPostgres(config.databaseUrl, { migrate: false }) : await openPglite(DEV_PGLITE_DIR);
try {
  const run = await runReminders(database.db, createTelegramBot(config.telegram), new Date(), APP_NAME, config.publicUrl, { accountId, period });
  console.log(`period ${run.period ?? '-'}: sent ${run.sent}, blocked ${run.blocked}, failed ${run.failed}`);
} finally {
  await database.close();
}
