import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ephemeralKeyring, parseKeyring, type Keyring } from '@hanhtrinh/crypto';
import { z } from 'zod';
import type { TelegramBotConfig } from './reminders/telegram-bot';

const emptyIsUnset = (value: unknown): unknown => (value === '' ? undefined : value);

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/** Dev database under the repo's gitignored .data/. */
export const DEV_PGLITE_DIR = path.join(REPO_ROOT, '.data', 'pglite');
/** Dev portraits and drawn pictures under the repo's gitignored .data/. */
const DEV_ART_DIR = path.join(REPO_ROOT, '.data', 'art');
/** The built SPA's page, which the public CV route serves with its own meta tags (same path in a release). */
const WEB_INDEX_HTML = path.join(REPO_ROOT, 'apps', 'web', 'dist', 'index.html');
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
/** The Vite dev server (apps/web), allowed as an origin outside production. */
const DEV_WEB_ORIGINS = ['http://localhost:5337', 'http://127.0.0.1:5337'];

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5336),
  /** Where people open the app (no trailing slash); the sign-in callback is PUBLIC_URL/auth/callback. */
  PUBLIC_URL: z.preprocess(emptyIsUnset, z.url().default('http://localhost:5337')),
  AUTH_ISSUER: z.preprocess(emptyIsUnset, z.url().default('https://auth.hoandat.com')),
  AUTH_CLIENT_ID: z.preprocess(emptyIsUnset, z.string().min(1).default('hanhtrinh-web')),
  /** Secret of the confidential client `hanhtrinh-web` (the IdP's HANHTRINH_WEB_CLIENT_SECRET). Unset: sign-in is off. */
  AUTH_CLIENT_SECRET: z.preprocess(emptyIsUnset, z.string().min(32).optional()),
  /** Postgres; unset: embedded PGlite under .data/ (dev only). */
  DATABASE_URL: z.preprocess(emptyIsUnset, z.url().optional()),
  /**
   * Keyring for money amounts: `kid:base64(32 bytes)[,kid:…]`, the first key encrypts, all decrypt. Required with
   * Postgres (DATABASE_URL) in any NODE_ENV, since amounts written there outlive the process; unset with PGlite (dev,
   * tests): a random key for this process only.
   */
  MONEY_KEYS: z.preprocess(emptyIsUnset, z.string().optional()),
  /** Portraits and drawn pictures (private files, one folder per account). Required in production. */
  ART_DIR: z.preprocess(emptyIsUnset, z.string().min(1).optional()),
  /** Bearer token of the PC agent that draws the pictures (docs/art-queue.md). Unset: the agent API answers 503. */
  AGENT_TOKEN: z.preprocess(emptyIsUnset, z.string().min(32).optional()),
  /**
   * Accounts whose pictures the owner's PC draws, comma-separated uuids (not a secret). Unset or empty: nobody's; the
   * others draw with their own OpenAI or Gemini key, or upload their own pictures.
   */
  ART_PC_ACCOUNT_IDS: z.preprocess(emptyIsUnset, z.string().optional()),
  /** The app's Telegram bot for reminders (docs/reminders.md): all three or none; unset, reminders go only as banners. */
  TELEGRAM_BOT_TOKEN: z.preprocess(emptyIsUnset, z.string().regex(/^\d+:[A-Za-z0-9_-]{30,}$/).optional()),
  TELEGRAM_BOT_USERNAME: z.preprocess(emptyIsUnset, z.string().regex(/^[A-Za-z0-9_]{5,32}$/).optional()),
  TELEGRAM_WEBHOOK_SECRET: z.preprocess(emptyIsUnset, z.string().regex(/^[A-Za-z0-9_-]{32,256}$/).optional()),
  TELEGRAM_API_URL: z.preprocess(emptyIsUnset, z.url().default('https://api.telegram.org')),
});

/** Where the image services are called. */
export interface AiImageApis {
  readonly openai: string;
  readonly gemini: string;
}

export const OFFICIAL_AI_IMAGE_APIS: AiImageApis = { openai: 'https://api.openai.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta' };

const UUID = z.uuid();

/** ART_PC_ACCOUNT_IDS as a set; null when an entry is not a uuid. */
export function parseAccountIds(value: string | undefined): ReadonlySet<string> | null {
  const ids = new Set<string>();
  for (const entry of (value ?? '').split(',')) {
    const id = entry.trim().toLowerCase();
    if (id === '') continue;
    if (!UUID.safeParse(id).success) return null;
    ids.add(id);
  }
  return ids;
}

export interface AuthConfig {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
}

export interface ServerConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly publicUrl: string;
  /** Origins allowed to make state-changing requests (CSRF check): the public origin, plus the dev web server. */
  readonly allowedOrigins: readonly string[];
  /** Sign-in through auth.hoandat.com; null when no client secret is set (the UI then says sign-in is unavailable). */
  readonly auth: AuthConfig | null;
  readonly databaseUrl: string | undefined;
  /** Keys of the money cipher (MONEY_KEYS). */
  readonly moneyKeys: Keyring;
  /** Folder of portraits and drawn pictures (ART_DIR). */
  readonly artDir: string;
  /** The PC agent's bearer token; null when the agent API is off. */
  readonly agentToken: string | null;
  /** Accounts the PC agent draws for (ART_PC_ACCOUNT_IDS); everyone else needs their own AI key. */
  readonly artPcAccountIds: ReadonlySet<string>;
  /** Base URLs of the image services drawn with a person's own key (the official ones; tests point them at fakes). */
  readonly aiImageApis: AiImageApis;
  /** The built index.html of the web app (apps/web/dist). */
  readonly webIndexHtml: string;
  /** The reminder bot; null when TELEGRAM_* is not set. */
  readonly telegram: TelegramBotConfig | null;
}

/** Validates env once at startup; throws with the offending keys so the process fails fast. */
export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid server env: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  const e = parsed.data;
  const production = e.NODE_ENV === 'production';
  if (production) {
    const missing = [
      !env.PORT && 'PORT',
      !e.DATABASE_URL && 'DATABASE_URL',
      !e.AUTH_CLIENT_SECRET && 'AUTH_CLIENT_SECRET',
      !env.PUBLIC_URL && 'PUBLIC_URL',
      !e.MONEY_KEYS && 'MONEY_KEYS',
      !e.ART_DIR && 'ART_DIR',
    ].filter(Boolean);
    if (missing.length > 0) throw new Error(`Invalid server env: ${missing.join(', ')} required in production`);
  }
  const publicUrl = e.PUBLIC_URL.replace(/\/+$/, '');
  const publicOrigin = new URL(publicUrl);
  if (production && publicOrigin.protocol !== 'https:') throw new Error('Invalid server env: PUBLIC_URL must be https in production');
  const issuer = new URL(e.AUTH_ISSUER);
  if (issuer.protocol !== 'https:' && (production || !LOOPBACK_HOSTS.includes(issuer.hostname))) {
    throw new Error('Invalid server env: AUTH_ISSUER must be https (http only on loopback outside production)');
  }
  // A random keyring only where nothing outlives the process: with Postgres, amounts written under it would be
  // unreadable after a restart.
  if (e.MONEY_KEYS === undefined && e.DATABASE_URL !== undefined) {
    throw new Error('Invalid server env: MONEY_KEYS required when DATABASE_URL is set (Postgres); a random keyring is only for PGlite');
  }
  const telegramKeys = [e.TELEGRAM_BOT_TOKEN, e.TELEGRAM_BOT_USERNAME, e.TELEGRAM_WEBHOOK_SECRET];
  const telegramSet = telegramKeys.filter((value) => value !== undefined).length;
  if (telegramSet !== 0 && telegramSet !== telegramKeys.length) {
    throw new Error('Invalid server env: TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME and TELEGRAM_WEBHOOK_SECRET go together');
  }
  // Never echo the value: it is key material.
  const moneyKeys = e.MONEY_KEYS === undefined ? ephemeralKeyring() : parseKeyring(e.MONEY_KEYS);
  if (!moneyKeys) throw new Error('Invalid server env: MONEY_KEYS must be kid:base64(32 bytes)[,kid:base64(32 bytes)…]');
  const artPcAccountIds = parseAccountIds(e.ART_PC_ACCOUNT_IDS);
  if (!artPcAccountIds) throw new Error('Invalid server env: ART_PC_ACCOUNT_IDS must be account uuids separated by commas');
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    publicUrl,
    allowedOrigins: [...new Set([publicOrigin.origin, ...(production ? [] : DEV_WEB_ORIGINS)])],
    auth: e.AUTH_CLIENT_SECRET
      ? { issuer: e.AUTH_ISSUER.replace(/\/+$/, ''), clientId: e.AUTH_CLIENT_ID, clientSecret: e.AUTH_CLIENT_SECRET, redirectUri: `${publicUrl}/auth/callback` }
      : null,
    databaseUrl: e.DATABASE_URL,
    moneyKeys,
    artDir: path.resolve(e.ART_DIR ?? DEV_ART_DIR),
    agentToken: e.AGENT_TOKEN ?? null,
    artPcAccountIds,
    aiImageApis: OFFICIAL_AI_IMAGE_APIS,
    webIndexHtml: WEB_INDEX_HTML,
    telegram:
      e.TELEGRAM_BOT_TOKEN && e.TELEGRAM_BOT_USERNAME && e.TELEGRAM_WEBHOOK_SECRET
        ? { token: e.TELEGRAM_BOT_TOKEN, username: e.TELEGRAM_BOT_USERNAME, webhookSecret: e.TELEGRAM_WEBHOOK_SECRET, apiBaseUrl: e.TELEGRAM_API_URL.replace(/\/+$/, '') }
        : null,
  };
}
