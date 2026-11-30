import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { Keyring } from './keyring';

/**
 * What the ciphers of this package share: AES-256-GCM with a subkey per account, HKDF-SHA256(master, salt = account
 * id, info), and the associated data JSON([info, account id, ...place]), so a ciphertext only opens for the account
 * and place it was written for. Each cipher has its own `info`, so two never share a key.
 *
 * Stored form: `version.kid.iv.tag.ciphertext`, the last three base64url. Changing any of this makes stored values
 * unreadable: the tests open ciphertexts written before this class existed. No error holds a plaintext or a key.
 */

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Subkeys kept in memory; the cache is dropped whole when full (a few hundred accounts at most use it at once). */
const SUBKEY_CACHE_MAX = 1000;

export interface SealedBoxOptions {
  /** Format version: the first part of every stored ciphertext. */
  readonly version: string;
  readonly info: string;
  /** The cipher's own error for a message. */
  readonly error: (message: string) => Error;
}

export class SealedBox {
  private readonly subkeys = new Map<string, Buffer>();

  constructor(
    private readonly keyring: Keyring,
    private readonly options: SealedBoxOptions,
  ) {}

  private subkey(kid: string, accountId: string): Buffer {
    const cacheKey = `${kid}\u0000${accountId}`;
    const cached = this.subkeys.get(cacheKey);
    if (cached) return cached;
    const master = this.keyring.keys.get(kid);
    if (!master) throw this.options.error('unknown key id');
    if (accountId === '') throw this.options.error('account id is required');
    const key = Buffer.from(hkdfSync('sha256', master, Buffer.from(accountId, 'utf8'), this.options.info, KEY_BYTES));
    if (this.subkeys.size >= SUBKEY_CACHE_MAX) this.subkeys.clear();
    this.subkeys.set(cacheKey, key);
    return key;
  }

  private associatedData(accountId: string, place: readonly string[]): Buffer {
    // JSON keeps the parts unambiguous whatever characters they contain.
    return Buffer.from(JSON.stringify([this.options.info, accountId, ...place]), 'utf8');
  }

  seal(accountId: string, place: readonly string[], plaintext: string): string {
    const kid = this.keyring.activeKid;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.subkey(kid, accountId), iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(this.associatedData(accountId, place));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [this.options.version, kid, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
  }

  open(accountId: string, place: readonly string[], sealed: string): string {
    const parts = sealed.split('.');
    const [version, kid, ivPart, tagPart, dataPart] = parts;
    if (version !== this.options.version) throw this.options.error('unsupported ciphertext version');
    if (parts.length !== 5 || kid === undefined || ivPart === undefined || tagPart === undefined || dataPart === undefined) {
      throw this.options.error('malformed ciphertext');
    }
    const iv = Buffer.from(ivPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw this.options.error('malformed ciphertext');
    const key = this.subkey(kid, accountId);
    try {
      const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(this.associatedData(accountId, place));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      throw this.options.error('ciphertext failed authentication');
    }
  }
}
