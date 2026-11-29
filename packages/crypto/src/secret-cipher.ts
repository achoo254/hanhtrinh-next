import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { Keyring } from './money-cipher';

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

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Format version: the first part of every stored ciphertext. */
export const SECRET_CIPHER_VERSION = 's1';
const HKDF_INFO = `hanhtrinh secret ${SECRET_CIPHER_VERSION}`;
/** Longest secret accepted: API keys are well below it. */
export const SECRET_MAX_LENGTH = 512;
const SUBKEY_CACHE_MAX = 1000;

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

function associatedData(accountId: string, field: SecretField): Buffer {
  return Buffer.from(JSON.stringify([HKDF_INFO, accountId, field.table, field.column]), 'utf8');
}

export class SecretCipher {
  private readonly subkeys = new Map<string, Buffer>();

  constructor(private readonly keyring: Keyring) {}

  private subkey(kid: string, accountId: string): Buffer {
    const cacheKey = `${kid}\u0000${accountId}`;
    const cached = this.subkeys.get(cacheKey);
    if (cached) return cached;
    const master = this.keyring.keys.get(kid);
    if (!master) throw new SecretCipherError('unknown key id');
    if (accountId === '') throw new SecretCipherError('account id is required');
    const key = Buffer.from(hkdfSync('sha256', master, Buffer.from(accountId, 'utf8'), HKDF_INFO, KEY_BYTES));
    if (this.subkeys.size >= SUBKEY_CACHE_MAX) this.subkeys.clear();
    this.subkeys.set(cacheKey, key);
    return key;
  }

  encrypt(accountId: string, field: SecretField, secret: string): string {
    if (secret.length === 0 || secret.length > SECRET_MAX_LENGTH) throw new SecretCipherError(`secret must be 1–${SECRET_MAX_LENGTH} characters`);
    const kid = this.keyring.activeKid;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.subkey(kid, accountId), iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(associatedData(accountId, field));
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [SECRET_CIPHER_VERSION, kid, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
  }

  decrypt(accountId: string, field: SecretField, sealed: string): string {
    const parts = sealed.split('.');
    const [version, kid, ivPart, tagPart, dataPart] = parts;
    if (version !== SECRET_CIPHER_VERSION) throw new SecretCipherError('unsupported ciphertext version');
    if (parts.length !== 5 || kid === undefined || ivPart === undefined || tagPart === undefined || dataPart === undefined) {
      throw new SecretCipherError('malformed ciphertext');
    }
    const iv = Buffer.from(ivPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new SecretCipherError('malformed ciphertext');
    const key = this.subkey(kid, accountId);
    try {
      const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(associatedData(accountId, field));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      throw new SecretCipherError('ciphertext failed authentication');
    }
  }
}
