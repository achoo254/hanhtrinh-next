/**
 * The private text of career records: what a journal entry says, the note of a salary change, and the title and note
 * of a work item. It is stored sealed
 * (@hanhtrinh/crypto's TextCipher, bound to its table, column and row). Plain text from before encryption is still
 * read: the start of the server seals it (seal-stored-texts.ts), and the dev database may keep some.
 *
 * Text that cannot be opened does not fail the request: it comes back null and its item says so. The failure is
 * logged with table, column, row and key id, never the value.
 */
import { isSealedText, sealedTextKeyId, TextCipherError, type TextField } from '@hanhtrinh/crypto';
import { sealedRowId, type CareerContext } from './career-context';

export const journalContentField = (id: string): TextField => ({ table: 'journal_entries', column: 'content', row: sealedRowId(id) });
export const salaryNoteField = (id: string): TextField => ({ table: 'salary_changes', column: 'note', row: sealedRowId(id) });
export const workItemTitleField = (id: string): TextField => ({ table: 'work_items', column: 'title', row: sealedRowId(id) });
export const workItemNoteField = (id: string): TextField => ({ table: 'work_items', column: 'note', row: sealedRowId(id) });

/** The text of a stored value, or `unreadable` when it is sealed and does not open. */
export type OpenedText = { readonly text: string } | 'unreadable';

export function sealText({ texts, accountId }: Pick<CareerContext, 'texts' | 'accountId'>, field: TextField, text: string): string {
  return texts.encrypt(accountId, field, text);
}

export function openText({ texts, accountId }: Pick<CareerContext, 'texts' | 'accountId'>, field: TextField, stored: string): OpenedText {
  if (!isSealedText(stored)) return { text: stored };
  try {
    return { text: texts.decrypt(accountId, field, stored) };
  } catch (error) {
    if (!(error instanceof TextCipherError)) throw error;
    console.warn('private text unreadable', { table: field.table, column: field.column, row: field.row, kid: sealedTextKeyId(stored), reason: error.message });
    return 'unreadable';
  }
}
