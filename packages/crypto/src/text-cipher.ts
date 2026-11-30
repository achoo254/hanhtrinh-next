import { KID_SOURCE, type Keyring } from './keyring';
import { SealedBox } from './sealed-box';

/**
 * Encryption of a person's private text at rest (journal entries, notes of salary changes), with the keyring of money
 * (MONEY_KEYS) and the construction of sealed-box.ts. The associated data binds a text to its account, table, column
 * and row. Its length shows through the ciphertext's, unlike an amount's.
 *
 * Stored form: `t1.kid.iv.tag.ciphertext`. A column can hold it next to text stored before encryption, so
 * `isSealedText` tells them apart by the exact shape, and text of that shape must be refused as input. As with money,
 * this is server-side encryption: a database dump or backup alone reveals no text, the server can still decrypt.
 */

/** Format version: the first part of every stored ciphertext. */
export const TEXT_CIPHER_VERSION = 't1';
/** 12-byte iv and 16-byte tag in base64url, then at least one byte of text. */
const SEALED_PATTERN = new RegExp(`^${TEXT_CIPHER_VERSION}\\.(${KID_SOURCE})\\.[A-Za-z0-9_-]{16}\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{2,}$`);

/** Where a text lives: part of the associated data, so the ciphertext only opens there. */
export interface TextField {
  readonly table: string;
  readonly column: string;
  /** The row's id. */
  readonly row: string;
}

export class TextCipherError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TextCipherError';
  }
}

/** Whether a stored value has the shape of a sealed text (not whether it opens). */
export function isSealedText(value: string): boolean {
  return SEALED_PATTERN.test(value);
}

/** The key id a sealed text names, for logs when it cannot be read; null for any other text. */
export function sealedTextKeyId(value: string): string | null {
  return SEALED_PATTERN.exec(value)?.[1] ?? null;
}

const place = (field: TextField): string[] => [field.table, field.column, field.row];

export class TextCipher {
  private readonly box: SealedBox;

  constructor(keyring: Keyring) {
    this.box = new SealedBox(keyring, {
      version: TEXT_CIPHER_VERSION,
      info: `hanhtrinh text ${TEXT_CIPHER_VERSION}`,
      error: (message) => new TextCipherError(message),
    });
  }

  encrypt(accountId: string, field: TextField, text: string): string {
    if (text === '') throw new TextCipherError('text must not be empty');
    return this.box.seal(accountId, place(field), text);
  }

  decrypt(accountId: string, field: TextField, sealed: string): string {
    return this.box.open(accountId, place(field), sealed);
  }
}
