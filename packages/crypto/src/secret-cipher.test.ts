import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ephemeralKeyring } from './keyring';
import { MoneyCipher } from './money-cipher';
import { SecretCipher, SecretCipherError, type SecretField } from './secret-cipher';

const ALICE = randomUUID();
const BOB = randomUUID();
const KEY_FIELD: SecretField = { table: 'art_ai_keys', column: 'key_sealed' };
const SECRET = 'sk-test-0123456789abcdefghij';

describe('SecretCipher', () => {
  it('round-trips a secret, with a fresh IV each time, and never stores it in clear', () => {
    const cipher = new SecretCipher(ephemeralKeyring());
    const first = cipher.encrypt(ALICE, KEY_FIELD, SECRET);
    const second = cipher.encrypt(ALICE, KEY_FIELD, SECRET);
    expect(first).not.toBe(second);
    expect(first.startsWith('s1.ephemeral.')).toBe(true);
    expect(first).not.toContain(SECRET);
    expect(cipher.decrypt(ALICE, KEY_FIELD, first)).toBe(SECRET);
  });

  it('only opens for the account, table and column it was written for', () => {
    const cipher = new SecretCipher(ephemeralKeyring());
    const sealed = cipher.encrypt(ALICE, KEY_FIELD, SECRET);
    expect(() => cipher.decrypt(BOB, KEY_FIELD, sealed)).toThrow(SecretCipherError);
    expect(() => cipher.decrypt(ALICE, { ...KEY_FIELD, column: 'other' }, sealed)).toThrow(SecretCipherError);
    expect(() => cipher.decrypt(ALICE, { ...KEY_FIELD, table: 'other' }, sealed)).toThrow(SecretCipherError);
  });

  it('does not share keys with the money cipher of the same keyring', () => {
    const keyring = ephemeralKeyring();
    const money = new MoneyCipher(keyring).encrypt(ALICE, { table: 'art_ai_keys', column: 'key_sealed', row: '' }, 42);
    const forged = money.replace(/^v2\./, 's1.');
    expect(() => new SecretCipher(keyring).decrypt(ALICE, KEY_FIELD, forged)).toThrow(SecretCipherError);
  });

  it('refuses malformed input without echoing it', () => {
    const cipher = new SecretCipher(ephemeralKeyring());
    for (const sealed of ['', 's1.a.b', 'v2.ephemeral.x.y.z', `s1.ephemeral.${'A'.repeat(16)}.${'A'.repeat(22)}.AAAA`]) {
      try {
        cipher.decrypt(ALICE, KEY_FIELD, sealed);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(SecretCipherError);
        if (sealed.length > 0) expect((error as Error).message).not.toContain(sealed);
      }
    }
    expect(() => cipher.encrypt(ALICE, KEY_FIELD, '')).toThrow(SecretCipherError);
  });
});
