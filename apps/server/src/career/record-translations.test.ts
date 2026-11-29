/**
 * Translations of the records the public CV shows (a job's title and description, a project's or achievement's title
 * and description, a certification's name and issuer) on PGlite, through both ways in: the web API and the MCP tools.
 * A patch merges language by language and field by field; null or blank removes one field, null for a language or the
 * whole object removes more. Only `en` and `zh-CN` and the fields of the kind are accepted, within the length limits
 * of the originals; an account never reads or changes another account's.
 */
import { positions } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mcpTestClient, type McpTestClient } from '../mcp/mcp-test-client';
import { apiRequest, startTestApp, type ApiMethod, type TestApp } from '../test-support';
import { mergeFieldTranslations } from './translations-merge';

let app: TestApp;
let mcp: McpTestClient;
let owner: { accountId: string; cookie: string };
let other: { accountId: string; cookie: string };

beforeAll(async () => {
  app = await startTestApp();
  mcp = mcpTestClient(app);
  owner = await app.signIn('record-translator');
  other = await app.signIn('record-bystander');
});
afterAll(async () => {
  await app.close();
});

const send = async (cookie: string, method: ApiMethod, path: string, body?: object): Promise<{ status: number; body: Record<string, unknown> }> => {
  const res = await apiRequest(app, cookie, method, path, body);
  return { status: res.status, body: res.body as Record<string, unknown> };
};
const created = async (cookie: string, path: string, body: object): Promise<Record<string, unknown>> => {
  const res = await send(cookie, 'POST', path, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
};

describe('mergeFieldTranslations', () => {
  const FIELDS = ['title', 'description'] as const;
  it('sets, removes and keeps field by field within each language, and null clears a language or all', () => {
    expect(mergeFieldTranslations(FIELDS, null, { en: { title: 'Engineer' } })).toEqual({ en: { title: 'Engineer' } });
    const stored = { en: { title: 'Engineer', description: 'APIs' }, 'zh-CN': { title: '工程师' } };
    expect(mergeFieldTranslations(FIELDS, stored, { en: { description: null } })).toEqual({ en: { title: 'Engineer' }, 'zh-CN': { title: '工程师' } });
    expect(mergeFieldTranslations(FIELDS, stored, { en: { title: 'Lead' } })).toEqual({ en: { title: 'Lead', description: 'APIs' }, 'zh-CN': { title: '工程师' } });
    expect(mergeFieldTranslations(FIELDS, stored, { 'zh-CN': null })).toEqual({ en: { title: 'Engineer', description: 'APIs' } });
    expect(mergeFieldTranslations(FIELDS, stored, { 'zh-CN': { title: null } })).toEqual({ en: { title: 'Engineer', description: 'APIs' } });
    expect(mergeFieldTranslations(FIELDS, stored, {})).toEqual(stored);
    expect(mergeFieldTranslations(FIELDS, { en: { title: 'x' } }, { en: { title: null } })).toBeNull();
    expect(mergeFieldTranslations(FIELDS, stored, null)).toBeNull();
  });
});

describe('the web API', () => {
  it('saves a job’s translations on create, merges each change field by field and clears them with null', async () => {
    const job = await created(owner.cookie, '/api/positions', {
      company: 'Công ty A',
      title: 'Kỹ sư phần mềm',
      startDate: '2020-01-01',
      translations: { en: { title: ' Software engineer ', description: 'Payments.' } },
    });
    expect(job.translations).toEqual({ en: { title: 'Software engineer', description: 'Payments.' } });
    const id = String(job.id);

    // Chinese title added, English description removed (blank), English title kept; other fields untouched.
    const changed = await send(owner.cookie, 'PATCH', `/api/positions/${id}`, { endDate: '2022-01-01', translations: { en: { description: '' }, 'zh-CN': { title: '软件工程师' } } });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ endDate: '2022-01-01', translations: { en: { title: 'Software engineer' }, 'zh-CN': { title: '软件工程师' } } });

    // A patch without translations keeps them.
    expect((await send(owner.cookie, 'PATCH', `/api/positions/${id}`, { description: 'Làm API.' })).body).toMatchObject({ translations: { en: { title: 'Software engineer' }, 'zh-CN': { title: '软件工程师' } } });
    expect((await send(owner.cookie, 'GET', `/api/positions/${id}`)).body).toMatchObject({ translations: { 'zh-CN': { title: '软件工程师' } } });

    expect((await send(owner.cookie, 'PATCH', `/api/positions/${id}`, { translations: null })).body).toMatchObject({ translations: null });
    const [row] = await app.handle.db.select({ translations: positions.translations }).from(positions).where(eq(positions.id, id));
    expect(row?.translations).toBeNull();
  });

  it('saves and merges the translations of an achievement and a certification', async () => {
    const job = await created(owner.cookie, '/api/positions', { company: 'B', title: 'Lead', startDate: '2023-01-01' });
    expect(job.translations).toBeNull();
    const base = `/api/positions/${String(job.id)}/achievements`;
    const achievement = await created(owner.cookie, base, { kind: 'project', title: 'Cổng thanh toán', translations: { 'zh-CN': { title: '支付网关' } } });
    const patched = await send(owner.cookie, 'PATCH', `${base}/${String(achievement.id)}`, { translations: { en: { title: 'Payment gateway', description: 'Two million users.' } } });
    expect(patched.body).toMatchObject({ translations: { en: { title: 'Payment gateway', description: 'Two million users.' }, 'zh-CN': { title: '支付网关' } } });
    const listed = await send(owner.cookie, 'GET', base);
    expect(listed.body).toMatchObject({ items: [{ translations: { 'zh-CN': { title: '支付网关' } } }] });

    const cert = await created(owner.cookie, '/api/certifications', { name: 'Chứng chỉ N2', issuer: 'Quỹ Nhật Bản', translations: { en: { name: 'JLPT N2', issuer: 'The Japan Foundation' } } });
    const certPatched = await send(owner.cookie, 'PATCH', `/api/certifications/${String(cert.id)}`, { translations: { en: { issuer: null }, 'zh-CN': { name: '日语 N2' } } });
    expect(certPatched.body).toMatchObject({ name: 'Chứng chỉ N2', translations: { en: { name: 'JLPT N2' }, 'zh-CN': { name: '日语 N2' } } });
  });

  it('refuses another language, another field, a non-object and a text longer than the original allows', async () => {
    const job = await created(owner.cookie, '/api/positions', { company: 'C', title: 'Dev', startDate: '2019-01-01' });
    const cert = await created(owner.cookie, '/api/certifications', { name: 'AWS' });
    const refused: readonly [string, object, string][] = [
      [`/api/positions/${String(job.id)}`, { translations: { fr: { title: 'Ingénieur' } } }, 'translations'],
      [`/api/positions/${String(job.id)}`, { translations: { vi: { title: 'Gốc' } } }, 'translations'],
      [`/api/positions/${String(job.id)}`, { translations: { en: { company: 'Company C' } } }, 'translations.en'],
      [`/api/positions/${String(job.id)}`, { translations: { en: 'Dev' } }, 'translations.en'],
      [`/api/positions/${String(job.id)}`, { translations: 'Dev' }, 'translations'],
      [`/api/positions/${String(job.id)}`, { translations: { en: { title: 'x'.repeat(201) } } }, 'translations.en.title'],
      [`/api/certifications/${String(cert.id)}`, { translations: { 'zh-CN': { issuedOn: '2020-01-01' } } }, 'translations.zh-CN'],
      [`/api/certifications/${String(cert.id)}`, { translations: { 'zh-CN': { issuer: 'x'.repeat(201) } } }, 'translations.zh-CN.issuer'],
    ];
    for (const [path, body, field] of refused) {
      const res = await send(owner.cookie, 'PATCH', path, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body).toEqual({ error: 'invalid-input', field });
    }
    expect((await send(owner.cookie, 'PATCH', `/api/positions/${String(job.id)}`, { translations: { en: { description: 'x'.repeat(5000) } } })).status).toBe(200);
  });

  it('never shows or changes another account’s', async () => {
    const job = await created(owner.cookie, '/api/positions', { company: 'D', title: 'Dev', startDate: '2018-01-01', translations: { en: { title: 'Owner only' } } });
    const cert = await created(owner.cookie, '/api/certifications', { name: 'Cert', translations: { en: { name: 'Owner cert' } } });
    expect((await send(other.cookie, 'PATCH', `/api/positions/${String(job.id)}`, { translations: { en: { title: 'Bystander' } } })).status).toBe(404);
    expect((await send(other.cookie, 'PATCH', `/api/certifications/${String(cert.id)}`, { translations: null })).status).toBe(404);
    const othersList = JSON.stringify((await send(other.cookie, 'GET', '/api/positions')).body);
    expect(othersList).not.toContain('Owner only');
    expect((await send(owner.cookie, 'GET', `/api/positions/${String(job.id)}`)).body).toMatchObject({ translations: { en: { title: 'Owner only' } } });
    expect((await send(owner.cookie, 'GET', `/api/certifications/${String(cert.id)}`)).body).toMatchObject({ translations: { en: { name: 'Owner cert' } } });
  });
});

describe('the MCP tools', () => {
  it('write translations with upsert_position, add/update_achievement, add/update_certification and read them back', async () => {
    const write = await mcp.token(owner.accountId, 'read_write');
    const read = await mcp.token(owner.accountId, 'read');
    const { position } = (await mcp.ok(write, 'upsert_position', {
      company: 'FPT',
      title: 'Kỹ sư',
      startDate: '2015-01-01',
      translations: { en: { title: 'Engineer' }, 'zh-CN': { title: '工程师' } },
    })) as { position: { id: string } };
    await mcp.ok(write, 'upsert_position', { id: position.id, translations: { en: { description: 'Built APIs.' }, 'zh-CN': null } });

    const { achievement } = (await mcp.ok(write, 'add_achievement', { positionId: position.id, kind: 'achievement', title: 'Giải nhất', translations: { en: { title: 'First prize' } } })) as {
      achievement: { id: string };
    };
    await mcp.ok(write, 'update_achievement', { id: achievement.id, translations: { 'zh-CN': { title: '一等奖' } } });

    const { certification } = (await mcp.ok(write, 'add_certification', { name: 'Chứng chỉ PMP', translations: { en: { name: 'PMP', issuer: 'PMI' } } })) as { certification: { id: string } };
    await mcp.ok(write, 'update_certification', { id: certification.id, translations: { en: { issuer: null } } });

    const summary = (await mcp.ok(read, 'get_profile_summary')) as { positions: { id: string; translations: unknown; achievements: { id: string; translations: unknown }[] }[] };
    const job = summary.positions.find((p) => p.id === position.id);
    expect(job?.translations).toEqual({ en: { title: 'Engineer', description: 'Built APIs.' } });
    expect(job?.achievements.find((a) => a.id === achievement.id)?.translations).toEqual({ en: { title: 'First prize' }, 'zh-CN': { title: '一等奖' } });

    const certs = (await mcp.ok(read, 'list_records', { kind: 'certifications' })) as { items: { id: string; translations: unknown }[] };
    expect(certs.items.find((c) => c.id === certification.id)?.translations).toEqual({ en: { name: 'PMP' } });

    // Another account sees none of it and cannot change it.
    const othersWrite = await mcp.token(other.accountId, 'read_write');
    expect((await mcp.fail(othersWrite, 'update_achievement', { id: achievement.id, translations: null })).code).toBe('not_found');
    expect((await mcp.fail(othersWrite, 'update_certification', { id: certification.id, translations: null })).code).toBe('not_found');
    const othersSummary = JSON.stringify(await mcp.ok(await mcp.token(other.accountId, 'read'), 'get_profile_summary'));
    expect(othersSummary).not.toContain('First prize');
  });

  it('refuse another language key or a field the kind does not have', async () => {
    const write = await mcp.token(owner.accountId, 'read_write');
    expect((await mcp.fail(write, 'add_certification', { name: 'X', translations: { ja: { name: 'X' } } })).code).toBe('invalid_arguments');
    expect((await mcp.fail(write, 'upsert_position', { company: 'E', title: 'Dev', startDate: '2014-01-01', translations: { en: { company: 'E Corp' } } })).code).toBe('invalid_arguments');
    const certs = (await mcp.ok(write, 'list_records', { kind: 'certifications' })) as { items: { name: string }[] };
    expect(certs.items.map((c) => c.name)).not.toContain('X');
  });
});
