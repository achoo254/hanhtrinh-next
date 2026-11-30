/**
 * Seals the private text still stored as plain text (from before encryption, written by the release before it, or
 * brought back by restoring an old backup). Runs before the server takes requests, every start; a text already sealed
 * is left alone, so it can run again and again.
 *
 * All or nothing: one transaction behind an advisory lock (one process at a time), rows locked, and every sealed text
 * opened again and compared before it is stored. A failure leaves everything as it was and stops the start, so a
 * release that cannot do it is rolled back. `updated_at` stays: the person changed nothing. Nothing here logs or
 * throws a text.
 */
import { isSealedText, type TextCipher, type TextField } from '@hanhtrinh/crypto';
import { journalEntries, salaryChanges, type Db } from '@hanhtrinh/db';
import { eq, isNotNull, sql } from 'drizzle-orm';
import { journalContentField, salaryNoteField } from './private-text';

/** Any fixed number, the same in every process, used for nothing else in this database. */
const LOCK_ID = 4_880_001;

export interface SealedCounts {
  readonly journalEntries: number;
  readonly salaryNotes: number;
}

function sealChecked(texts: TextCipher, accountId: string, field: TextField, text: string): string {
  const sealed = texts.encrypt(accountId, field, text);
  if (!isSealedText(sealed) || texts.decrypt(accountId, field, sealed) !== text) {
    throw new Error(`sealed text does not read back: ${field.table}.${field.column} ${field.row}`);
  }
  return sealed;
}

export async function sealStoredTexts(db: Db, texts: TextCipher): Promise<SealedCounts> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_ID})`);
    const entries = await tx
      .select({ id: journalEntries.id, accountId: journalEntries.accountId, text: journalEntries.content })
      .from(journalEntries)
      .for('update');
    const plainEntries = entries.filter((row) => row.text !== '' && !isSealedText(row.text));
    for (const { id, accountId, text } of plainEntries) {
      await tx.update(journalEntries).set({ content: sealChecked(texts, accountId, journalContentField(id), text) }).where(eq(journalEntries.id, id));
    }

    const changes = await tx
      .select({ id: salaryChanges.id, accountId: salaryChanges.accountId, text: salaryChanges.note })
      .from(salaryChanges)
      .where(isNotNull(salaryChanges.note))
      .for('update');
    let salaryNotes = 0;
    for (const { id, accountId, text } of changes) {
      if (text === null || text === '' || isSealedText(text)) continue;
      await tx.update(salaryChanges).set({ note: sealChecked(texts, accountId, salaryNoteField(id), text) }).where(eq(salaryChanges.id, id));
      salaryNotes++;
    }
    return { journalEntries: plainEntries.length, salaryNotes };
  });
}
