import { randomBytes } from 'node:crypto';

const KEY_BYTES = 32;
/** What a key id looks like, as a pattern source: other patterns are built from it. */
export const KID_SOURCE = '[A-Za-z0-9_-]{1,32}';
export const KID_PATTERN = new RegExp(`^${KID_SOURCE}$`);
const BASE64_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/;

export interface Keyring {
  /** Key id of every new ciphertext: the first entry of MONEY_KEYS. */
  readonly activeKid: string;
  readonly keys: ReadonlyMap<string, Buffer>;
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
 * A random keyring that lives only as long as the process: for dev and tests, where no MONEY_KEYS is set. What is
 * written with it cannot be read after a restart.
 */
export function ephemeralKeyring(): Keyring {
  return { activeKid: 'ephemeral', keys: new Map([['ephemeral', randomBytes(KEY_BYTES)]]) };
}
