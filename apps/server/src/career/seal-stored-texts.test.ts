import { randomUUID } from 'node:crypto';
import { ephemeralKeyring, isSealedText, TextCipher } from '@hanhtrinh/crypto';
import { journalEntries, openPglite, salaryChanges, type DbHandle } from '@hanhtrinh/db';
import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { accountForSub } from '../auth/session';
import { journalContentField, salaryNoteField } from './private-text';
import { sealStoredTexts } from './seal-stored-texts';

const WRITTEN = new Date('2024-01-02T03:04:05Z');
const times = { createdAt: WRITTEN, updatedAt: WRITTEN };

let handle: DbHandle;
let alice = '';
let bob = '';
const texts = new TextCipher(ephemeralKeyring());
const ids = { plain: randomUUID(), sealed: randomUUID(), bob: randomUUID(), note: randomUUID(), noNote: randomUUID() };
let alreadySealed = '';

beforeAll(async () => {
  handle = await openPglite();
  alice = await accountForSub(handle.db, 'alice', WRITTEN);
  bob = await accountForSub(handle.db, 'bob', WRITTEN);
  alreadySealed = texts.encrypt(alice, journalContentField(ids.sealed), 'Sealed before');
  await handle.db.insert(journalEntries).values([
    { id: ids.plain, accountId: alice, happenedOn: '2024-01-01', content: 'Đọc được 🎉\n- dòng hai', ...times },
    { id: ids.sealed, accountId: alice, happenedOn: '2024-01-02', content: alreadySealed, ...times },
    { id: ids.bob, accountId: bob, happenedOn: '2024-01-03', content: "t1.is how Bob's note starts", ...times },
  ]);
  const change = { accountId: alice, monthlySalary: 'unused', reason: 'raise' as const, ...times };
  await handle.db.insert(salaryChanges).values([
    { ...change, id: ids.note, effectiveOn: '2024-01-01', note: 'Thư tăng lương' },
    { ...change, id: ids.noNote, effectiveOn: '2024-01-02', note: null },
  ]);
});
afterAll(() => handle.close());

const stored = async () => ({
  journal: await handle.db.select().from(journalEntries).orderBy(asc(journalEntries.happenedOn)),
  changes: await handle.db.select().from(salaryChanges).orderBy(asc(salaryChanges.effectiveOn)),
});

it('changes nothing when one text fails, then seals every plain text once, for its own account and row', async () => {
  const before = await stored();
  const encrypt = texts.encrypt.bind(texts);
  const failing = vi.spyOn(texts, 'encrypt').mockImplementation((accountId, field, text) => {
    // The last one: the journal entries are already updated in the transaction by then.
    if (field.table === 'salary_changes') throw new Error('no key');
    return encrypt(accountId, field, text);
  });
  await expect(sealStoredTexts(handle.db, texts)).rejects.toThrow('no key');
  failing.mockRestore();
  expect(await stored()).toEqual(before);

  // A ciphertext that reads back as something else is refused too.
  const wrong = vi.spyOn(texts, 'decrypt').mockReturnValue('something else');
  await expect(sealStoredTexts(handle.db, texts)).rejects.toThrow('does not read back');
  wrong.mockRestore();
  expect(await stored()).toEqual(before);

  expect(await sealStoredTexts(handle.db, texts)).toEqual({ journalEntries: 2, salaryNotes: 1 });
  const after = await stored();
  expect(after.journal.every((row) => isSealedText(row.content))).toBe(true);
  expect(after.journal.map((row) => texts.decrypt(row.accountId, journalContentField(row.id), row.content))).toEqual([
    'Đọc được 🎉\n- dòng hai',
    'Sealed before',
    "t1.is how Bob's note starts",
  ]);
  expect(after.journal[1]?.content).toBe(alreadySealed);
  expect(texts.decrypt(alice, salaryNoteField(ids.note), after.changes[0]?.note ?? '')).toBe('Thư tăng lương');
  expect(after.changes[1]?.note).toBeNull();
  for (const row of [...after.journal, ...after.changes]) expect(row.updatedAt).toEqual(WRITTEN);

  expect(await sealStoredTexts(handle.db, texts)).toEqual({ journalEntries: 0, salaryNotes: 0 });
  expect(await stored()).toEqual(after);
});
