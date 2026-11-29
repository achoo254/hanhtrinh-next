/**
 * Translations of the headline and bio (English, Simplified Chinese) on PGlite, through both ways in: the web API and
 * the MCP tools. A patch merges language by language, null removes one language or all; only `en` and `zh-CN` are
 * accepted, within the length limits of the originals; an account never reads or changes another account's.
 */
import { profiles, readTranslations } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mcpTestClient, type McpTestClient } from '../mcp/mcp-test-client';
import { apiRequest, startTestApp, type TestApp } from '../test-support';
import { mergeTranslations } from './translations-merge';

let app: TestApp;
let mcp: McpTestClient;
let owner: { accountId: string; cookie: string };
let other: { accountId: string; cookie: string };

beforeAll(async () => {
  app = await startTestApp();
  mcp = mcpTestClient(app);
  owner = await app.signIn('translator');
  other = await app.signIn('bystander');
});
afterAll(async () => {
  await app.close();
});

const put = (cookie: string, body: object) => apiRequest(app, cookie, 'PUT', '/api/profile', body);
const get = async (cookie: string): Promise<Record<string, unknown>> => (await apiRequest(app, cookie, 'GET', '/api/profile')).body as Record<string, unknown>;

describe('mergeTranslations', () => {
  it('sets, removes and keeps language by language, and null clears all', () => {
    expect(mergeTranslations(null, { en: 'Hi' })).toEqual({ en: 'Hi' });
    expect(mergeTranslations({ en: 'Hi', 'zh-CN': '你好' }, { en: null })).toEqual({ 'zh-CN': '你好' });
    expect(mergeTranslations({ en: 'Hi' }, { 'zh-CN': '你好' })).toEqual({ en: 'Hi', 'zh-CN': '你好' });
    expect(mergeTranslations({ en: 'Hi' }, { en: null })).toBeNull();
    expect(mergeTranslations({ en: 'Hi' }, {})).toEqual({ en: 'Hi' });
    expect(mergeTranslations({ en: 'Hi' }, null)).toBeNull();
  });
});

describe('readTranslations', () => {
  it('keeps only the known languages with text', () => {
    expect(readTranslations({ en: 'Hi', fr: 'Salut', 'zh-CN': '  ' })).toEqual({ en: 'Hi' });
    for (const odd of [null, 'en', ['Hi'], { en: 3 }, {}]) expect(readTranslations(odd), JSON.stringify(odd)).toBeNull();
  });
});

describe('the web API', () => {
  it('starts with none, saves and reads them back, merging each change', async () => {
    expect(await get(owner.cookie)).toMatchObject({ headlineTranslations: null, bioTranslations: null });

    const saved = await put(owner.cookie, {
      headline: 'Kỹ sư backend',
      headlineTranslations: { en: ' Backend engineer ', 'zh-CN': '后端工程师' },
      bioTranslations: { en: 'Eight years on payments.' },
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      headline: 'Kỹ sư backend',
      headlineTranslations: { en: 'Backend engineer', 'zh-CN': '后端工程师' },
      bioTranslations: { en: 'Eight years on payments.' },
    });

    // One language removed (null or blank), the other kept; a field left out stays as it is.
    await put(owner.cookie, { headlineTranslations: { 'zh-CN': null }, bioTranslations: { en: '', 'zh-CN': '八年支付系统经验。' } });
    expect(await get(owner.cookie)).toMatchObject({
      headline: 'Kỹ sư backend',
      headlineTranslations: { en: 'Backend engineer' },
      bioTranslations: { 'zh-CN': '八年支付系统经验。' },
    });

    // Null as a whole clears them; the database holds SQL null again, not an empty object.
    await put(owner.cookie, { bioTranslations: null });
    expect(await get(owner.cookie)).toMatchObject({ bioTranslations: null, headlineTranslations: { en: 'Backend engineer' } });
    const [row] = await app.handle.db.select({ bio: profiles.bioTranslations }).from(profiles).where(eq(profiles.accountId, owner.accountId));
    expect(row?.bio).toBeNull();
  });

  it('refuses another key, a non-object, and a text longer than the original allows', async () => {
    const refused = [
      [{ headlineTranslations: { fr: 'Ingénieur' } }, 'headlineTranslations'],
      [{ bioTranslations: { vi: 'Gốc' } }, 'bioTranslations'],
      [{ bioTranslations: 'Eight years' }, 'bioTranslations'],
      [{ headlineTranslations: { en: 'x'.repeat(201) } }, 'headlineTranslations.en'],
      [{ bioTranslations: { 'zh-CN': 'x'.repeat(5001) } }, 'bioTranslations.zh-CN'],
    ] as const;
    for (const [body, field] of refused) {
      const res = await put(owner.cookie, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body).toEqual({ error: 'invalid-input', field });
    }
    expect((await put(owner.cookie, { bioTranslations: { en: 'x'.repeat(5000) } })).status).toBe(200);
  });

  it('never shows or changes another account’s', async () => {
    await put(owner.cookie, { headlineTranslations: { en: 'Owner only' } });
    expect(await get(other.cookie)).toMatchObject({ headlineTranslations: null });
    await put(other.cookie, { headlineTranslations: { en: 'Bystander' } });
    expect(await get(owner.cookie)).toMatchObject({ headlineTranslations: { en: 'Owner only' } });
  });
});

describe('the MCP tools', () => {
  it('update_profile sets and removes translations, get_profile_summary returns them, each account its own', async () => {
    const write = await mcp.token(owner.accountId, 'read_write');
    const read = await mcp.token(owner.accountId, 'read');
    const changed = await mcp.ok(write, 'update_profile', { headlineTranslations: { en: 'Staff engineer', 'zh-CN': '资深工程师' }, bioTranslations: { 'zh-CN': '简介' } });
    expect(changed).toMatchObject({ profile: { headlineTranslations: { en: 'Staff engineer', 'zh-CN': '资深工程师' }, bioTranslations: { 'zh-CN': '简介' } } });

    await mcp.ok(write, 'update_profile', { headlineTranslations: { en: null } });
    expect(await mcp.ok(read, 'get_profile_summary')).toMatchObject({ profile: { headlineTranslations: { 'zh-CN': '资深工程师' }, bioTranslations: { 'zh-CN': '简介' } } });

    const otherSummary = await mcp.ok(await mcp.token(other.accountId, 'read'), 'get_profile_summary');
    expect(otherSummary).toMatchObject({ profile: { headlineTranslations: { en: 'Bystander' }, bioTranslations: null } });
  });

  it('update_profile refuses another language key', async () => {
    const write = await mcp.token(owner.accountId, 'read_write');
    const failure = await mcp.fail(write, 'update_profile', { bioTranslations: { ja: '自己紹介' } });
    expect(failure.code).toBe('invalid_arguments');
    expect(await get(owner.cookie)).toMatchObject({ bioTranslations: { 'zh-CN': '简介' } });
  });
});
