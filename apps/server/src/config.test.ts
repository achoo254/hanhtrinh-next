import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const PRODUCTION = {
  NODE_ENV: 'production',
  PORT: '4880',
  PUBLIC_URL: 'https://hanhtrinh.hoandat.com',
  DATABASE_URL: 'postgres://localhost:5432/hanhtrinh',
  AUTH_CLIENT_SECRET: 'x'.repeat(40),
  // A random key per run: no key material in the repository.
  MONEY_KEYS: `k1:${randomBytes(32).toString('base64')}`,
  ART_DIR: '/var/lib/hanhtrinh/art',
};

describe('loadConfig', () => {
  it('runs in dev with nothing set: PGlite, sign-in off, the dev web origin allowed', () => {
    const config = loadConfig({});
    expect(config.port).toBe(5336);
    expect(config.databaseUrl).toBeUndefined();
    expect(config.auth).toBeNull();
    expect(config.allowedOrigins).toContain('http://localhost:5337');
    expect(config.agentToken).toBeNull();
  });

  it('takes the Telegram bot only with its token, username and webhook secret together', () => {
    const bot = { TELEGRAM_BOT_TOKEN: `123456:${'a'.repeat(35)}`, TELEGRAM_BOT_USERNAME: 'hanhtrinh_bot', TELEGRAM_WEBHOOK_SECRET: 's'.repeat(40) };
    expect(loadConfig({ ...PRODUCTION, ...bot }).telegram).toMatchObject({ username: 'hanhtrinh_bot', apiBaseUrl: 'https://api.telegram.org' });
    expect(loadConfig(PRODUCTION).telegram).toBeNull();
    expect(() => loadConfig({ ...PRODUCTION, ...bot, TELEGRAM_WEBHOOK_SECRET: undefined })).toThrow(/go together/);
    expect(() => loadConfig({ ...PRODUCTION, ...bot, TELEGRAM_BOT_TOKEN: 'not-a-token' })).toThrow(/TELEGRAM_BOT_TOKEN/);
  });

  it('takes the art folder and the PC agent token, refusing a short token', () => {
    const config = loadConfig({ ...PRODUCTION, AGENT_TOKEN: 'a'.repeat(40) });
    expect(config.artDir).toBe('/var/lib/hanhtrinh/art');
    expect(config.agentToken).toBe('a'.repeat(40));
    expect(() => loadConfig({ ...PRODUCTION, AGENT_TOKEN: 'short' })).toThrow(/AGENT_TOKEN/);
  });

  it('takes the accounts the PC draws for, nobody when unset, and refuses an entry that is not a uuid', () => {
    expect(loadConfig(PRODUCTION).artPcAccountIds.size).toBe(0);
    const owner = '6F1C2A3B-4D5E-4F60-8172-839405A6B7C8';
    const other = '0a1b2c3d-4e5f-4a6b-8c7d-8e9fa0b1c2d3';
    expect([...loadConfig({ ...PRODUCTION, ART_PC_ACCOUNT_IDS: ` ${owner}, ${other},` }).artPcAccountIds]).toEqual([owner.toLowerCase(), other]);
    expect(() => loadConfig({ ...PRODUCTION, ART_PC_ACCOUNT_IDS: `${owner},owner` })).toThrow(/ART_PC_ACCOUNT_IDS/);
    expect(loadConfig(PRODUCTION).aiImageApis.openai).toBe('https://api.openai.com/v1');
  });

  it('takes a complete production env: sign-in on with the hanhtrinh-web client, only the public origin allowed', () => {
    const config = loadConfig(PRODUCTION);
    expect(config.port).toBe(4880);
    expect(config.auth).toEqual({
      issuer: 'https://auth.hoandat.com',
      clientId: 'hanhtrinh-web',
      clientSecret: PRODUCTION.AUTH_CLIENT_SECRET,
      redirectUri: 'https://hanhtrinh.hoandat.com/auth/callback',
    });
    expect(config.allowedOrigins).toEqual(['https://hanhtrinh.hoandat.com']);
  });

  it.each(['DATABASE_URL', 'AUTH_CLIENT_SECRET', 'PUBLIC_URL', 'MONEY_KEYS', 'ART_DIR'] as const)('fails fast in production without %s', (key) => {
    const env: Record<string, string | undefined> = { ...PRODUCTION, [key]: undefined };
    expect(() => loadConfig(env)).toThrow(new RegExp(`${key}.*required in production`));
  });

  it('refuses a plain-http public URL in production and a short client secret anywhere', () => {
    expect(() => loadConfig({ ...PRODUCTION, PUBLIC_URL: 'http://hanhtrinh.hoandat.com' })).toThrow(/https/);
    expect(() => loadConfig({ AUTH_CLIENT_SECRET: 'short' })).toThrow(/AUTH_CLIENT_SECRET/);
  });

  it('refuses a plain-http issuer except on loopback outside production', () => {
    expect(() => loadConfig({ AUTH_ISSUER: 'http://auth.example' })).toThrow(/AUTH_ISSUER/);
    expect(loadConfig({ AUTH_ISSUER: 'http://127.0.0.1:9000' }).nodeEnv).toBe('development');
  });

  it('reads the money keyring, refuses a malformed one without echoing it, and makes a random one outside production', () => {
    expect(loadConfig(PRODUCTION).moneyKeys.activeKid).toBe('k1');
    const bad = 'k1:c2hvcnQ=';
    expect(() => loadConfig({ ...PRODUCTION, MONEY_KEYS: bad })).toThrow(/MONEY_KEYS/);
    expect(() => loadConfig({ ...PRODUCTION, MONEY_KEYS: bad })).not.toThrow(new RegExp(bad));
    expect(() => loadConfig({ MONEY_KEYS: bad })).toThrow(/MONEY_KEYS/);
    expect(loadConfig({}).moneyKeys.keys.size).toBe(1);
  });

  it.each(['development', 'test'])('refuses a random keyring with Postgres even when NODE_ENV is %s', (nodeEnv) => {
    const env = { NODE_ENV: nodeEnv, DATABASE_URL: PRODUCTION.DATABASE_URL };
    expect(() => loadConfig(env)).toThrow(/MONEY_KEYS required when DATABASE_URL is set/);
    expect(loadConfig({ ...env, MONEY_KEYS: PRODUCTION.MONEY_KEYS }).moneyKeys.activeKid).toBe('k1');
    expect(loadConfig({ NODE_ENV: nodeEnv }).moneyKeys.activeKid).toBe('ephemeral');
  });
});
