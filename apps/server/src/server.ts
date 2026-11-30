import { SecretCipher, TextCipher } from '@hanhtrinh/crypto';
import { openPglite, openPostgres, purgeExpiredSessions } from '@hanhtrinh/db';
import { createApp } from './app';
import { runAiArtWorker } from './art/ai-art-worker';
import { ArtFiles } from './art/art-files';
import { sweepArtFiles } from './art/art-sweep';
import { sealStoredTexts } from './career/seal-stored-texts';
import { APP_NAME } from './mcp/tool-kit';
import { runReminders } from './reminders/reminder-job';
import { purgeExpiredLinkCodes } from './reminders/reminder-store';
import { createTelegramBot } from './reminders/telegram-bot';
import { DEV_PGLITE_DIR, loadConfig } from './config';

/** How often expired and unused sessions are deleted (the privacy page promises it). */
const SESSION_PURGE_MS = 60 * 60_000;

const config = loadConfig();
// Migrations run on open, so the schema always matches the code that starts.
const database = config.databaseUrl ? await openPostgres(config.databaseUrl, { migrate: true }) : await openPglite(DEV_PGLITE_DIR);
console.log(config.databaseUrl ? 'database: Postgres (DATABASE_URL)' : `database: PGlite at ${DEV_PGLITE_DIR}`);

// Postgres only, where MONEY_KEYS is required: sealing a dev database with a random keyring would lose its text.
if (config.databaseUrl) {
  const sealed = await sealStoredTexts(database.db, new TextCipher(config.moneyKeys));
  if (sealed.journalEntries + sealed.salaryNotes > 0) console.info(`private texts sealed: ${sealed.journalEntries} journal entries, ${sealed.salaryNotes} salary notes`);
}

async function purgeSessions(): Promise<void> {
  try {
    const gone = await purgeExpiredSessions(database.db, new Date());
    if (gone > 0) console.info(`sessions purged: ${gone}`);
  } catch (error) {
    console.warn('session purge failed', error instanceof Error ? error.message : String(error));
  }
}
const artFiles = new ArtFiles(config.artDir);
/** Files no row names any more: accounts deleted, pictures replaced, a crash between file and row. */
async function sweepArt(): Promise<void> {
  try {
    const gone = await sweepArtFiles(database.db, artFiles);
    if (gone > 0) console.info(`art files swept: ${gone}`);
  } catch (error) {
    console.warn('art file sweep failed', error instanceof Error ? error.message : String(error));
  }
}
const hourly = (): void => {
  void purgeSessions();
  void sweepArt();
};
hourly();
const purgeTimer = setInterval(hourly, SESSION_PURGE_MS);
purgeTimer.unref();

const bot = config.telegram ? createTelegramBot(config.telegram) : null;
/** How often the reminder job looks whether a period is due (it sends each period once, from 20:00 Vietnam time). */
const REMINDER_CHECK_MS = 10 * 60_000;
async function remind(): Promise<void> {
  if (!bot) return;
  try {
    const now = new Date();
    await purgeExpiredLinkCodes(database.db, now);
    const run = await runReminders(database.db, bot, now, APP_NAME, config.publicUrl);
    if (run.sent + run.blocked + run.failed > 0) console.info(`reminders ${run.period ?? ''}: sent ${run.sent}, blocked ${run.blocked}, failed ${run.failed}`);
  } catch (error) {
    console.warn('reminder run failed', error instanceof Error ? error.message : String(error));
  }
}
void remind();
const reminderTimer = setInterval(() => void remind(), REMINDER_CHECK_MS);
reminderTimer.unref();

/** How often the AI worker looks for pictures to draw with a person's own key. */
const AI_ART_CHECK_MS = 15_000;
const aiWorker = { db: database.db, files: artFiles, secrets: new SecretCipher(config.moneyKeys), apis: config.aiImageApis };
let aiArtRunning = false;
async function drawWithOwnKeys(): Promise<void> {
  // One pass at a time: a slow drawing must not stack a second pass on top of it.
  if (aiArtRunning) return;
  aiArtRunning = true;
  try {
    const run = await runAiArtWorker(aiWorker);
    if (run.done + run.failed > 0) console.info(`ai art: done ${run.done}, failed ${run.failed}`);
  } catch (error) {
    console.warn('ai art run failed', error instanceof Error ? error.message : String(error));
  } finally {
    aiArtRunning = false;
  }
}
const aiArtTimer = setInterval(() => void drawWithOwnKeys(), AI_ART_CHECK_MS);
aiArtTimer.unref();

const app = createApp({ config, db: database.db, artFiles, bot });
// Loopback only: nginx (production) or the Vite dev server (dev) is in front.
const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`server on 127.0.0.1:${config.port} (${config.nodeEnv}); sign-in ${config.auth ? 'on' : 'off (no AUTH_CLIENT_SECRET)'}; reminders ${bot ? 'on' : 'banners only (no TELEGRAM_*)'}`);
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  console.log(`${signal}: stopping`);
  clearInterval(purgeTimer);
  clearInterval(reminderTimer);
  clearInterval(aiArtTimer);
  server.close();
  await database.close();
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void shutdown(signal));
