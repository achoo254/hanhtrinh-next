/**
 * Translations of a skill's name (the public CV shows it in the viewer's language) on PGlite, through both ways in:
 * the web API and upsert_skill. A patch merges language by language; null or blank removes one, null as a whole
 * removes all. Only `en` and `zh-CN` and the field `name` are accepted, within the length limit of the name; upsert_skill
 * matches a skill by its original name only, never by a translation; an account never reads or changes another's.
 */
import { skills } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mcpTestClient, type McpTestClient } from '../mcp/mcp-test-client';
import { apiRequest, startTestApp, type ApiMethod, type TestApp } from '../test-support';

let app: TestApp;
let mcp: McpTestClient;
let owner: { accountId: string; cookie: string };
let other: { accountId: string; cookie: string };

beforeAll(async () => {
  app = await startTestApp();
  mcp = mcpTestClient(app);
  owner = await app.signIn('skill-translator');
  other = await app.signIn('skill-bystander');
});
afterAll(async () => {
  await app.close();
});

const send = async (cookie: string, method: ApiMethod, path: string, body?: object): Promise<{ status: number; body: Record<string, unknown> }> => {
  const res = await apiRequest(app, cookie, method, path, body);
  return { status: res.status, body: res.body as Record<string, unknown> };
};

describe('the web API', () => {
  it('saves a skill’s translations on create, merges each change language by language and clears them with null', async () => {
    const res = await send(owner.cookie, 'POST', '/api/skills', { name: 'Quản lý dự án', level: 3, translations: { en: { name: ' Project management ' } } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.translations).toEqual({ en: { name: 'Project management' } });
    const path = `/api/skills/${String(res.body.id)}`;

    const changed = await send(owner.cookie, 'PATCH', path, { level: 4, translations: { 'zh-CN': { name: '项目管理' } } });
    expect(changed.body).toMatchObject({ level: 4, translations: { en: { name: 'Project management' }, 'zh-CN': { name: '项目管理' } } });
    // A patch without translations keeps them; a blank one removes that language.
    expect((await send(owner.cookie, 'PATCH', path, { startedYear: 2019 })).body).toMatchObject({ translations: { 'zh-CN': { name: '项目管理' } } });
    expect((await send(owner.cookie, 'PATCH', path, { translations: { en: { name: '' } } })).body).toMatchObject({ translations: { 'zh-CN': { name: '项目管理' } } });
    expect((await send(owner.cookie, 'GET', '/api/skills')).body).toMatchObject({ items: [{ translations: { 'zh-CN': { name: '项目管理' } } }] });

    expect((await send(owner.cookie, 'PATCH', path, { translations: null })).body).toMatchObject({ translations: null });
    const [row] = await app.handle.db.select({ translations: skills.translations }).from(skills).where(eq(skills.id, String(res.body.id)));
    expect(row?.translations).toBeNull();
  });

  it('refuses another language, another field, a non-object and a name longer than the original allows', async () => {
    const skill = await send(owner.cookie, 'POST', '/api/skills', { name: 'Go', level: 2 });
    const path = `/api/skills/${String(skill.body.id)}`;
    const refused: readonly [object, string][] = [
      [{ translations: { ja: { name: 'Go' } } }, 'translations'],
      [{ translations: { vi: { name: 'Go' } } }, 'translations'],
      [{ translations: { en: { level: 'expert' } } }, 'translations.en'],
      [{ translations: { en: 'Go' } }, 'translations.en'],
      [{ translations: { 'zh-CN': { name: 'x'.repeat(101) } } }, 'translations.zh-CN.name'],
    ];
    for (const [body, field] of refused) {
      const res = await send(owner.cookie, 'PATCH', path, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body).toEqual({ error: 'invalid-input', field });
    }
    expect((await send(owner.cookie, 'PATCH', path, { translations: { en: { name: 'x'.repeat(100) } } })).status).toBe(200);
  });

  it('never shows or changes another account’s', async () => {
    const skill = await send(owner.cookie, 'POST', '/api/skills', { name: 'Kotlin', level: 3, translations: { en: { name: 'Owner skill' } } });
    expect((await send(other.cookie, 'PATCH', `/api/skills/${String(skill.body.id)}`, { translations: null })).status).toBe(404);
    expect(JSON.stringify((await send(other.cookie, 'GET', '/api/skills')).body)).not.toContain('Owner skill');
    expect((await send(owner.cookie, 'GET', `/api/skills/${String(skill.body.id)}`)).body).toMatchObject({ translations: { en: { name: 'Owner skill' } } });
  });
});

describe('the MCP tools', () => {
  it('upsert_skill writes and merges translations, matching by the original name only; the read tools return them', async () => {
    const write = await mcp.token(owner.accountId, 'read_write');
    const read = await mcp.token(owner.accountId, 'read');
    const { skill } = (await mcp.ok(write, 'upsert_skill', { name: 'Giao tiếp', level: 3, translations: { en: { name: 'Communication' } } })) as { skill: { id: string } };

    // Matched by name, whatever its case: the translations merge into the same skill, no duplicate.
    const again = (await mcp.ok(write, 'upsert_skill', { name: 'GIAO TIẾP', translations: { 'zh-CN': { name: '沟通' } } })) as { skill: { id: string; translations: unknown }; action: string };
    expect(again).toMatchObject({ action: 'updated', skill: { id: skill.id, translations: { en: { name: 'Communication' }, 'zh-CN': { name: '沟通' } } } });

    // A translated name is not a match: it makes a new skill of that name.
    const byTranslation = (await mcp.ok(write, 'upsert_skill', { name: 'Communication', level: 2 })) as { skill: { id: string; translations: unknown }; action: string };
    expect(byTranslation.action).toBe('created');
    expect(byTranslation.skill.id).not.toBe(skill.id);
    expect(byTranslation.skill.translations).toBeNull();

    await mcp.ok(write, 'upsert_skill', { id: skill.id, translations: { en: null } });
    const summary = (await mcp.ok(read, 'get_profile_summary')) as { skills: { id: string; translations: unknown }[] };
    expect(summary.skills.find((s) => s.id === skill.id)?.translations).toEqual({ 'zh-CN': { name: '沟通' } });
    const context = (await mcp.ok(read, 'get_assessment_context')) as { skills: { id: string; translations: unknown }[] };
    expect(context.skills.find((s) => s.id === skill.id)?.translations).toEqual({ 'zh-CN': { name: '沟通' } });

    // Another account sees none of it and cannot change it.
    const othersWrite = await mcp.token(other.accountId, 'read_write');
    expect((await mcp.fail(othersWrite, 'upsert_skill', { id: skill.id, translations: null })).code).toBe('not_found');
    expect(JSON.stringify(await mcp.ok(await mcp.token(other.accountId, 'read'), 'get_profile_summary'))).not.toContain('沟通');
  });

  it('refuses another language key or a field skills do not have', async () => {
    const write = await mcp.token(owner.accountId, 'read_write');
    expect((await mcp.fail(write, 'upsert_skill', { name: 'Rust', level: 2, translations: { fr: { name: 'Rust' } } })).code).toBe('invalid_arguments');
    expect((await mcp.fail(write, 'upsert_skill', { name: 'Rust', level: 2, translations: { en: { level: 'expert' } } })).code).toBe('invalid_arguments');
    const summary = (await mcp.ok(write, 'get_profile_summary')) as { skills: { name: string }[] };
    expect(summary.skills.map((s) => s.name)).not.toContain('Rust');
  });
});
