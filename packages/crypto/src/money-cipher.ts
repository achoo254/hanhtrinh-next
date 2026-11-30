import { KID_PATTERN, type Keyring } from './keyring';
import { SealedBox } from './sealed-box';

/**
 * Encryption of money amounts at rest (income, salaries). AES-256-GCM with a keyring read from env, so a master key
 * can be rotated: the first key encrypts, every key decrypts. Each account gets its own subkey,
 * HKDF-SHA256(master, salt = account id, info = HKDF_INFO), and the associated data binds a ciphertext to the account,
 * table, column and row it was written for: a value copied into another row, column or account fails to decrypt.
 *
 * Stored form: `v2.kid.iv.tag.ciphertext`, the format version then base64url parts. The version leads so that a later
 * format can be read next to this one (decrypt picks the format by it); it is also in the HKDF info and the associated
 * data. The plaintext is the amount in whole VND as exactly 16 decimal digits, zero-padded (Number.MAX_SAFE_INTEGER
 * has 16), so every ciphertext has the same length and its size reveals nothing about the amount. A database dump or
 * backup alone therefore reveals no amount; the server, which holds the keyring, can still decrypt (the privacy page
 * says so).
 */

/** Format version: the first part of every stored ciphertext. */
export const MONEY_CIPHER_VERSION = 'v2';
const HKDF_INFO = `hanhtrinh money ${MONEY_CIPHER_VERSION}`;
/** Digits of the fixed-length plaintext: enough for Number.MAX_SAFE_INTEGER. */
const PLAINTEXT_DIGITS = 16;
/** Exactly PLAINTEXT_DIGITS digits. */
const PLAINTEXT_PATTERN = /^\d{16}$/;

/** Where an amount lives: it is part of the associated data, so the ciphertext only opens there. */
export interface MoneyField {
  readonly table: string;
  readonly column: string;
  /** The row's stable key within the account (its id, or the year of an income row). */
  readonly row: string;
}

export class MoneyCipherError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyCipherError';
  }
}

/** A whole number of VND that JavaScript holds exactly. */
export function isMoneyAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

const place = (field: MoneyField): string[] => [field.table, field.column, field.row];

/**
 * The key id a stored ciphertext names, for logs when it cannot be read; null when the text is not of this format.
 * Never returns any other part of it.
 */
export function ciphertextKeyId(sealed: string): string | null {
  const [version, kid] = sealed.split('.', 2);
  return version === MONEY_CIPHER_VERSION && kid !== undefined && KID_PATTERN.test(kid) ? kid : null;
}

export class MoneyCipher {
  private readonly box: SealedBox;

  constructor(keyring: Keyring) {
    this.box = new SealedBox(keyring, { version: MONEY_CIPHER_VERSION, info: HKDF_INFO, error: (message) => new MoneyCipherError(message) });
  }

  encrypt(accountId: string, field: MoneyField, amount: number): string {
    if (!isMoneyAmount(amount)) throw new MoneyCipherError('amount must be a safe integer of at least 0');
    return this.box.seal(accountId, place(field), String(amount).padStart(PLAINTEXT_DIGITS, '0'));
  }

  decrypt(accountId: string, field: MoneyField, sealed: string): number {
    const plaintext = this.box.open(accountId, place(field), sealed);
    const amount = PLAINTEXT_PATTERN.test(plaintext) ? Number(plaintext) : Number.NaN;
    if (!isMoneyAmount(amount)) throw new MoneyCipherError('decrypted value is not an amount');
    return amount;
  }
}
