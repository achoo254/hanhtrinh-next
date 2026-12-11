/**
 * The private text of career records: what a journal entry says, the note of a salary change, the title, note, project
 * and blocker of a work item, and the title and note of a follow-up. It is stored sealed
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
export const workItemProjectField = (id: string): TextField => ({ table: 'work_items', column: 'project', row: sealedRowId(id) });
export const workItemBlockerField = (id: string): TextField => ({ table: 'work_items', column: 'blocker', row: sealedRowId(id) });
export const followUpTitleField = (id: string): TextField => ({ table: 'work_follow_ups', column: 'title', row: sealedRowId(id) });
export const followUpNoteField = (id: string): TextField => ({ table: 'work_follow_ups', column: 'note', row: sealedRowId(id) });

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

/** An optional private text: null when there is none, 'unreadable' when it cannot be opened. */
export function openOptional(ctx: CareerContext, field: TextField, stored: string | null): string | null | 'unreadable' {
  if (stored === null) return null;
  const opened = openText(ctx, field, stored);
  return opened === 'unreadable' ? 'unreadable' : opened.text;
}

export const readable = (text: string | null | 'unreadable'): string | null => (text === 'unreadable' ? null : text);

export function sealOptional(ctx: CareerContext, field: TextField, text: string | null): string | null {
  return text === null ? null : sealText(ctx, field, text);
}
