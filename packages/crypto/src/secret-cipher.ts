import type { Keyring } from './keyring';
import { SealedBox } from './sealed-box';

/**
 * Encryption of short secrets at rest (a person's own API key for an image service), with the same keyring as money
 * (MONEY_KEYS) and the same construction: AES-256-GCM, a subkey per account HKDF-SHA256(master, salt = account id,
 * info = HKDF_INFO), and associated data binding the ciphertext to the account, table and column it was written for.
 * The HKDF info differs from the money cipher's, so the two never share a key.
 *
 * Stored form: `s1.kid.iv.tag.ciphertext`, the format version then base64url parts. As with money, this is
 * server-side encryption: a database dump or backup alone reveals no secret, the server holding the keyring can still
 * decrypt (the privacy page says so). No message here ever contains a secret or key material.
 */

/** Format version: the first part of every stored ciphertext. */
export const SECRET_CIPHER_VERSION = 's1';
const HKDF_INFO = `hanhtrinh secret ${SECRET_CIPHER_VERSION}`;
/** Longest secret accepted: API keys are well below it. */
export const SECRET_MAX_LENGTH = 512;

/** Where a secret lives: part of the associated data, so the ciphertext only opens there. */
export interface SecretField {
  readonly table: string;
  readonly column: string;
}

export class SecretCipherError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretCipherError';
  }
}

const place = (field: SecretField): string[] => [field.table, field.column];

export class SecretCipher {
  private readonly box: SealedBox;

  constructor(keyring: Keyring) {
    this.box = new SealedBox(keyring, { version: SECRET_CIPHER_VERSION, info: HKDF_INFO, error: (message) => new SecretCipherError(message) });
  }

  encrypt(accountId: string, field: SecretField, secret: string): string {
    if (secret.length === 0 || secret.length > SECRET_MAX_LENGTH) throw new SecretCipherError(`secret must be 1–${SECRET_MAX_LENGTH} characters`);
    return this.box.seal(accountId, place(field), secret);
  }

  decrypt(accountId: string, field: SecretField, sealed: string): string {
    return this.box.open(accountId, place(field), sealed);
  }
}
