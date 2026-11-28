import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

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

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Format version: the first part of every stored ciphertext. */
export const MONEY_CIPHER_VERSION = 'v2';
const HKDF_INFO = `hanhtrinh money ${MONEY_CIPHER_VERSION}`;
/** Digits of the fixed-length plaintext: enough for Number.MAX_SAFE_INTEGER. */
const PLAINTEXT_DIGITS = 16;
/** Exactly PLAINTEXT_DIGITS digits. */
const PLAINTEXT_PATTERN = /^\d{16}$/;
const KID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/;
/** Subkeys kept in memory; the cache is dropped whole when full (a few hundred accounts at most use it at once). */
const SUBKEY_CACHE_MAX = 1000;

export interface Keyring {
  /** Key id of every new ciphertext: the first entry of MONEY_KEYS. */
  readonly activeKid: string;
  readonly keys: ReadonlyMap<string, Buffer>;
}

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

/**
 * Parses MONEY_KEYS, `kid:base64(32 bytes)[,kid:base64(32 bytes)…]`. Null on any malformed or duplicate entry;
 * never echoes key material.
 */
export function parseKeyring(value: string): Keyring | null {
  const keys = new Map<string, Buffer>();
  let activeKid: string | undefined;
  for (const entry of value.split(',')) {
    const separator = entry.indexOf(':');
    if (separator <= 0) return null;
    const kid = entry.slice(0, separator).trim();
    const encoded = entry.slice(separator + 1).trim();
    if (!KID_PATTERN.test(kid) || keys.has(kid) || !BASE64_PATTERN.test(encoded)) return null;
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== KEY_BYTES) return null;
    keys.set(kid, key);
    activeKid ??= kid;
  }
  return activeKid ? { activeKid, keys } : null;
}

/**
 * A random keyring that lives only as long as the process: for dev and tests, where no MONEY_KEYS is set. Amounts
 * written with it cannot be read after a restart.
 */
export function ephemeralKeyring(): Keyring {
  return { activeKid: 'ephemeral', keys: new Map([['ephemeral', randomBytes(KEY_BYTES)]]) };
}

/** A whole number of VND that JavaScript holds exactly. */
export function isMoneyAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function associatedData(accountId: string, field: MoneyField): Buffer {
  // JSON keeps the parts unambiguous whatever characters they contain.
  return Buffer.from(JSON.stringify([HKDF_INFO, accountId, field.table, field.column, field.row]), 'utf8');
}

/**
 * The key id a stored ciphertext names, for logs when it cannot be read; null when the text is not of this format.
 * Never returns any other part of it.
 */
export function ciphertextKeyId(sealed: string): string | null {
  const [version, kid] = sealed.split('.', 2);
  return version === MONEY_CIPHER_VERSION && kid !== undefined && KID_PATTERN.test(kid) ? kid : null;
}

export class MoneyCipher {
  private readonly subkeys = new Map<string, Buffer>();

  constructor(private readonly keyring: Keyring) {}

  private subkey(kid: string, accountId: string): Buffer {
    const cacheKey = `${kid}\u0000${accountId}`;
    const cached = this.subkeys.get(cacheKey);
    if (cached) return cached;
    const master = this.keyring.keys.get(kid);
    if (!master) throw new MoneyCipherError('unknown key id');
    if (accountId === '') throw new MoneyCipherError('account id is required');
    const key = Buffer.from(hkdfSync('sha256', master, Buffer.from(accountId, 'utf8'), HKDF_INFO, KEY_BYTES));
    if (this.subkeys.size >= SUBKEY_CACHE_MAX) this.subkeys.clear();
    this.subkeys.set(cacheKey, key);
    return key;
  }

  encrypt(accountId: string, field: MoneyField, amount: number): string {
    if (!isMoneyAmount(amount)) throw new MoneyCipherError('amount must be a safe integer of at least 0');
    const kid = this.keyring.activeKid;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.subkey(kid, accountId), iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(associatedData(accountId, field));
    const plaintext = String(amount).padStart(PLAINTEXT_DIGITS, '0');
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [MONEY_CIPHER_VERSION, kid, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
  }

  decrypt(accountId: string, field: MoneyField, sealed: string): number {
    const parts = sealed.split('.');
    const [version, kid, ivPart, tagPart, dataPart] = parts;
    if (version !== MONEY_CIPHER_VERSION) throw new MoneyCipherError('unsupported ciphertext version');
    if (parts.length !== 5 || kid === undefined || ivPart === undefined || tagPart === undefined || dataPart === undefined) {
      throw new MoneyCipherError('malformed ciphertext');
    }
    const iv = Buffer.from(ivPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new MoneyCipherError('malformed ciphertext');
    const key = this.subkey(kid, accountId);
    let plaintext: string;
    try {
      const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(associatedData(accountId, field));
      decipher.setAuthTag(tag);
      plaintext = Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      throw new MoneyCipherError('ciphertext failed authentication');
    }
    const amount = PLAINTEXT_PATTERN.test(plaintext) ? Number(plaintext) : Number.NaN;
    if (!isMoneyAmount(amount)) throw new MoneyCipherError('decrypted value is not an amount');
    return amount;
  }
}
