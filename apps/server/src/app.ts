import { MoneyCipher, SecretCipher, TextCipher } from '@hanhtrinh/crypto';
import type { Db } from '@hanhtrinh/db';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { agentRoutes } from './art/agent-routes';
import { ArtFiles } from './art/art-files';
import { artRoutes } from './art/art-routes';
import { assessmentRoutes } from './assessments/assessment-routes';
import { accountDeletedRoute } from './auth/account-deleted';
import { authRoutes } from './auth/auth-routes';
import { requireAllowedOrigin } from './auth/origin-check';
import { careerRoutes } from './career/career-routes';
import type { ServerConfig } from './config';
import { databaseErrorAsHttp, errorForLog } from './database-errors';
import { HttpError } from './http-error';
import { mcpRoutes } from './mcp/mcp-routes';
import { APP_NAME } from './mcp/tool-kit';
import { tokenRoutes } from './mcp/token-routes';
import { cvReviewRoutes } from './public/cv-review-routes';
import { publicRoutes } from './public/public-routes';
import { intelNotifier } from './intel/intel-notify';
import { intelRoutes } from './intel/intel-routes';
import { reminderRoutes, telegramWebhookRoute } from './reminders/reminder-routes';
import { createTelegramBot, type TelegramBot } from './reminders/telegram-bot';

export interface AppDeps {
  readonly config: ServerConfig;
  readonly db: Db;
  /** Portraits and drawn pictures; defaults to config.artDir. */
  readonly artFiles?: ArtFiles;
  /** The reminder bot; defaults to the one of config.telegram (none when unset). */
  readonly bot?: TelegramBot | null;
}

export function createApp({ config, db, artFiles = new ArtFiles(config.artDir), bot = config.telegram ? createTelegramBot(config.telegram) : null }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // nginx in front (one hop): req.ip is the visitor, for the rate limits.
  app.set('trust proxy', 'loopback');
  app.use(helmet({ contentSecurityPolicy: false }));

  app.get('/healthz', (_req, res) => {
    res.type('text/plain').send('ok');
  });

  // Sign-in round trips per IP: generous, because mobile carriers and offices put many people behind one address.
  const signInLimit = rateLimit({ windowMs: 15 * 60_000, limit: 100, standardHeaders: 'draft-8', legacyHeaders: false });
  app.use(['/auth/login', '/auth/callback'], signInLimit);
  // The IdP's account-deletion notice comes server to server, without an Origin: ahead of the same-origin check.
  app.use(accountDeletedRoute(config, db, Date.now, (accountId) => artFiles.removeAccount(accountId)));
  const ciphers = { cipher: new MoneyCipher(config.moneyKeys), texts: new TextCipher(config.moneyKeys) };
  // The person's own AI key, sealed with the same keyring as money.
  const secrets = new SecretCipher(config.moneyKeys);
  // MCP authenticates with a personal token or an IdP access token in the Authorization header, never the session
  // cookie: no Origin check. Its Protected Resource Metadata is public too.
  app.use(mcpRoutes(config, db, ciphers, secrets, artFiles, intelNotifier(db, bot, APP_NAME, config.publicUrl)));
  // The PC agent calls with its own bearer token (or a signed URL), from a script: no Origin check either.
  app.use(agentRoutes(config, db, artFiles));
  // Telegram posts its updates with a secret header, without an Origin.
  app.use(telegramWebhookRoute(db, bot, APP_NAME, config.publicUrl));
  // The public CV is read by anyone (GET only): no session, no Origin check.
  app.use(publicRoutes(config, db, artFiles, APP_NAME));
  app.use(requireAllowedOrigin(config.allowedOrigins));
  app.use(authRoutes(config, db));
  app.use(careerRoutes(config, db, ciphers));
  app.use(cvReviewRoutes(config, db, ciphers));
  app.use(tokenRoutes(config, db));
  app.use(artRoutes(config, db, artFiles, secrets));
  app.use(reminderRoutes(config, db, bot));
  app.use(assessmentRoutes(config, db, ciphers));
  app.use(intelRoutes(config, db, ciphers));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'not-found')));

  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    const known = error instanceof HttpError ? error : databaseErrorAsHttp(error);
    if (known) {
      res.status(known.status).json({ error: known.code, ...known.extra });
      return;
    }
    console.error('request failed', errorForLog(error));
    res.status(500).json({ error: 'server-error' });
  };
  app.use(errors);
  return app;
}
