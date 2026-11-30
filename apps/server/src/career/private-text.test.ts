import { TextCipher, ephemeralKeyring, isSealedText } from '@hanhtrinh/crypto';
import { journalEntries, salaryChanges } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mcpTestClient } from '../mcp/mcp-test-client';
import { apiRequest, startTestApp, type ApiMethod, type TestApp } from '../test-support';
import { journalContentField, salaryNoteField } from './private-text';

const TEXT = 'Được khen sau bản thiết kế mới';
const NOTE = 'Thư tăng lương tháng 5';

let app: TestApp;
let texts: TextCipher;
let accountId = '';
let cookie = '';

beforeAll(async () => {
  app = await startTestApp();
  texts = new TextCipher(app.config.moneyKeys);
  ({ accountId, cookie } = await app.signIn('private-text'));
});
afterAll(() => app.close());

const api = async (method: ApiMethod, path: string, body?: object): Promise<Record<string, unknown>> =>
  (await apiRequest(app, cookie, method, path, body)).body as Record<string, unknown>;

async function newEntry(): Promise<string> {
  return String((await api('POST', '/api/journal', { happenedOn: '2025-01-01', content: TEXT, tags: ['khen'] })).id);
}
async function newChange(): Promise<string> {
  return String((await api('POST', '/api/salary-changes', { effectiveOn: '2025-05-01', monthlySalary: 100, reason: 'raise', note: NOTE })).id);
}
const storeContent = (id: string, content: string) => app.handle.db.update(journalEntries).set({ content }).where(eq(journalEntries.id, id));
const storeNote = (id: string, note: string) => app.handle.db.update(salaryChanges).set({ note }).where(eq(salaryChanges.id, id));
const storedContent = async (id: string) => (await app.handle.db.select().from(journalEntries).where(eq(journalEntries.id, id)))[0]?.content;
const storedNote = async (id: string) => (await app.handle.db.select().from(salaryChanges).where(eq(salaryChanges.id, id)))[0]?.note;

describe('private text', () => {
  it('stores only ciphertext, made and changed through the web or MCP', async () => {
    const mcp = mcpTestClient(app);
    const token = await mcp.token(accountId, 'read_write');
    const entry = await newEntry();
    const change = await newChange();
    const viaMcp = String(((await mcp.ok(token, 'add_journal_entry', { happenedOn: '2025-02-02', content: TEXT })).journalEntry as { id: string }).id);
    const checkStored = async (): Promise<void> => {
      for (const [stored, field] of [
        [await storedContent(entry), journalContentField(entry)],
        [await storedContent(viaMcp), journalContentField(viaMcp)],
        [await storedNote(change), salaryNoteField(change)],
      ] as const) {
        expect(isSealedText(stored ?? ''), field.table).toBe(true);
        expect(texts.decrypt(accountId, field, stored ?? '')).not.toBe('');
      }
    };
    await checkStored();
    expect(await api('PATCH', `/api/journal/${entry}`, { content: 'Changed' })).toMatchObject({ content: 'Changed' });
    expect(await api('PATCH', `/api/salary-changes/${change}`, { note: 'Changed' })).toMatchObject({ note: 'Changed' });
    expect((await mcp.ok(token, 'update_journal_entry', { id: viaMcp, content: 'Changed' })).journalEntry).toMatchObject({ content: 'Changed' });
    await checkStored();
    for (const id of [entry, viaMcp]) await api('DELETE', `/api/journal/${id}`);
    await api('DELETE', `/api/salary-changes/${change}`);
  });

  it('reads sealed and plain values alike, and a change to another field keeps the stored text', async () => {
    const entry = await newEntry();
    const change = await newChange();
    await storeContent(entry, TEXT);
    await storeNote(change, NOTE);
    expect(await api('GET', `/api/journal/${entry}`)).toMatchObject({ content: TEXT });
    expect(await api('GET', `/api/salary-changes/${change}`)).toMatchObject({ note: NOTE });

    const content = texts.encrypt(accountId, journalContentField(entry), TEXT);
    const note = texts.encrypt(accountId, salaryNoteField(change), NOTE);
    await storeContent(entry, content);
    await storeNote(change, note);
    expect(await api('GET', `/api/journal/${entry}`)).toMatchObject({ content: TEXT });
    expect(await api('GET', '/api/journal')).toMatchObject({ items: [{ id: entry, content: TEXT }] });
    expect(await api('PATCH', `/api/journal/${entry}`, { tags: ['x'] })).toMatchObject({ content: TEXT, tags: ['x'] });
    expect(await api('PATCH', `/api/salary-changes/${change}`, { estimated: true })).toMatchObject({ note: NOTE, estimated: true });
    expect(await storedContent(entry)).toBe(content);
    expect(await storedNote(change)).toBe(note);

    expect(await api('PATCH', `/api/salary-changes/${change}`, { note: null })).toMatchObject({ note: null });
    expect(await storedNote(change)).toBeNull();
    await api('DELETE', `/api/journal/${entry}`);
    await api('DELETE', `/api/salary-changes/${change}`);
  });

  it('a value that does not open is null and marked, never shown or logged, and is kept until replaced', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const entry = await newEntry();
    const other = await newEntry();
    const change = await newChange();
    // Sealed for another row, and with another key.
    const moved = texts.encrypt(accountId, journalContentField(other), TEXT);
    const foreign = new TextCipher(ephemeralKeyring()).encrypt(accountId, salaryNoteField(change), NOTE);
    await storeContent(entry, moved);
    await storeNote(change, foreign);

    expect(await api('GET', `/api/journal/${entry}`)).toMatchObject({ content: null, unreadable: true, tags: ['khen'] });
    expect(((await api('GET', '/api/journal')).items as unknown[]).length).toBe(2);
    const salary = await api('GET', `/api/salary-changes/${change}`);
    expect(salary).toMatchObject({ note: null, noteUnreadable: true, monthlySalary: 100 });
    expect(salary).not.toHaveProperty('unreadable');
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain(entry);
    for (const secret of [moved, foreign, TEXT, NOTE]) expect(logged).not.toContain(secret);

    expect(await api('PATCH', `/api/journal/${entry}`, { tags: ['y'] })).toMatchObject({ content: null, unreadable: true });
    expect(await storedContent(entry)).toBe(moved);
    expect(await api('PATCH', `/api/journal/${entry}`, { content: 'New text' })).toMatchObject({ content: 'New text' });
    for (const id of [entry, other]) await api('DELETE', `/api/journal/${id}`);
    await api('DELETE', `/api/salary-changes/${change}`);
    warn.mockRestore();
  });

  it('MCP finds sealed text without accents, and an unreadable entry by its tags', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const mcp = mcpTestClient(app);
    const token = await mcp.token(accountId, 'read');
    const entry = await newEntry();
    await storeContent(entry, texts.encrypt(accountId, journalContentField(entry), TEXT));
    expect(await mcp.ok(token, 'search_history', { query: 'ban thiet ke' })).toMatchObject({ total: 1, results: [{ id: entry, content: TEXT }] });
    await storeContent(entry, texts.encrypt(accountId, journalContentField(accountId), TEXT));
    expect(await mcp.ok(token, 'search_history', { query: 'ban thiet ke' })).toMatchObject({ total: 0 });
    expect(await mcp.ok(token, 'search_history', { query: 'khen' })).toMatchObject({ total: 1, results: [{ id: entry, content: null, unreadable: true }] });
    expect(await mcp.ok(token, 'list_records', { kind: 'journal' })).toMatchObject({ items: [{ id: entry, content: null, unreadable: true }] });
    await api('DELETE', `/api/journal/${entry}`);
    warn.mockRestore();
  });

  it('refuses text shaped like a stored ciphertext', async () => {
    const entry = await newEntry();
    const sealed = texts.encrypt(accountId, journalContentField(entry), TEXT);
    expect(isSealedText(sealed)).toBe(true);
    expect(await api('PATCH', `/api/journal/${entry}`, { content: sealed })).toEqual({ error: 'invalid-input', field: 'content' });
    expect(await api('POST', '/api/salary-changes', { effectiveOn: '2025-05-01', monthlySalary: 1, reason: 'raise', note: ` ${sealed} ` })).toEqual({ error: 'invalid-input', field: 'note' });
    await api('DELETE', `/api/journal/${entry}`);
  });
});
