import { openPglite, openPostgres, purgeExpiredSessions } from '@hanhtrinh/db';
import { createApp } from './app';
import { ArtFiles } from './art/art-files';
import { sweepArtFiles } from './art/art-repository';
import { DEV_PGLITE_DIR, loadConfig } from './config';

/** How often expired and unused sessions are deleted (the privacy page promises it). */
const SESSION_PURGE_MS = 60 * 60_000;

const config = loadConfig();
// Migrations run on open, so the schema always matches the code that starts.
const database = config.databaseUrl ? await openPostgres(config.databaseUrl, { migrate: true }) : await openPglite(DEV_PGLITE_DIR);
console.log(config.databaseUrl ? 'database: Postgres (DATABASE_URL)' : `database: PGlite at ${DEV_PGLITE_DIR}`);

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

const app = createApp({ config, db: database.db, artFiles });
// Loopback only: nginx (production) or the Vite dev server (dev) is in front.
const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`server on 127.0.0.1:${config.port} (${config.nodeEnv}); sign-in ${config.auth ? 'on' : 'off (no AUTH_CLIENT_SECRET)'}`);
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  console.log(`${signal}: stopping`);
  clearInterval(purgeTimer);
  server.close();
  await database.close();
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void shutdown(signal));
