import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ephemeralKeyring, parseKeyring, type Keyring } from './keyring';
import { ciphertextKeyId, MoneyCipher, MoneyCipherError, type MoneyField } from './money-cipher';

/** Keys are generated per run: no key material is ever written into the repository. */
const key = (): string => randomBytes(32).toString('base64');
const keyring = (value: string): Keyring => {
  const parsed = parseKeyring(value);
  if (!parsed) throw new Error('test keyring did not parse');
  return parsed;
};

const ALICE = randomUUID();
const BOB = randomUUID();
const GROSS_2024: MoneyField = { table: 'income_years', column: 'gross_actual', row: '2024' };

describe('parseKeyring', () => {
  it('takes kid:base64 entries, the first one encrypts', () => {
    const parsed = keyring(`k2:${key()}, k1:${key()}`);
    expect(parsed.activeKid).toBe('k2');
    expect([...parsed.keys.keys()]).toEqual(['k2', 'k1']);
  });

  it.each([
    ['empty', ''],
    ['no kid', `:${key()}`],
    ['no separator', key()],
    ['short key', `k1:${randomBytes(16).toString('base64')}`],
    ['bad kid', `k.1:${key()}`],
    ['duplicate kid', `k1:${key()},k1:${key()}`],
    ['not base64', 'k1:not base64!'],
  ])('refuses %s', (_name, value) => {
    expect(parseKeyring(value)).toBeNull();
  });
});

describe('MoneyCipher', () => {
  it('round-trips amounts, with a fresh IV each time', () => {
    const cipher = new MoneyCipher(ephemeralKeyring());
    for (const amount of [0, 1, 25_000_000, Number.MAX_SAFE_INTEGER]) {
      const sealed = cipher.encrypt(ALICE, GROSS_2024, amount);
      expect(sealed.split('.')).toHaveLength(5);
      expect(sealed.startsWith('v2.ephemeral.')).toBe(true);
      expect(cipher.decrypt(ALICE, GROSS_2024, sealed)).toBe(amount);
    }
    expect(cipher.encrypt(ALICE, GROSS_2024, 5)).not.toBe(cipher.encrypt(ALICE, GROSS_2024, 5));
  });

  it('makes ciphertexts of one length whatever the amount, so their size reveals no digit count', () => {
    const cipher = new MoneyCipher(ephemeralKeyring());
    const lengths = new Set([0, 7, 25_000_000, Number.MAX_SAFE_INTEGER].map((amount) => cipher.encrypt(ALICE, GROSS_2024, amount).length));
    expect(lengths.size).toBe(1);
    expect(cipher.encrypt(ALICE, GROSS_2024, 0)).toHaveLength(cipher.encrypt(ALICE, GROSS_2024, Number.MAX_SAFE_INTEGER).length);
  });

  it('refuses a ciphertext without the current format version', () => {
    const cipher = new MoneyCipher(ephemeralKeyring());
    const sealed = cipher.encrypt(ALICE, GROSS_2024, 30_000_000);
    expect(() => cipher.decrypt(ALICE, GROSS_2024, sealed.slice('v2.'.length))).toThrow(/version/);
    expect(() => cipher.decrypt(ALICE, GROSS_2024, `v1.${sealed.slice('v2.'.length)}`)).toThrow(/version/);
  });

  it('names the key id of a ciphertext for logs, and nothing for text of another format', () => {
    const cipher = new MoneyCipher(keyring(`k7:${key()}`));
    expect(ciphertextKeyId(cipher.encrypt(ALICE, GROSS_2024, 1))).toBe('k7');
    expect(ciphertextKeyId('garbage')).toBeNull();
    expect(ciphertextKeyId('v2.bad kid.x.y.z')).toBeNull();
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('refuses to encrypt %s', (amount) => {
    expect(() => new MoneyCipher(ephemeralKeyring()).encrypt(ALICE, GROSS_2024, amount)).toThrow(MoneyCipherError);
  });

  it('keeps old ciphertext readable after a rotation (new kid prepended) and writes with the new kid', () => {
    const oldKey = key();
    const before = new MoneyCipher(keyring(`k1:${oldKey}`));
    const sealed = before.encrypt(ALICE, GROSS_2024, 42_000_000);

    const after = new MoneyCipher(keyring(`k2:${key()},k1:${oldKey}`));
    expect(after.decrypt(ALICE, GROSS_2024, sealed)).toBe(42_000_000);
    expect(after.encrypt(ALICE, GROSS_2024, 1).startsWith('v2.k2.')).toBe(true);

    // Dropping the old key makes its ciphertext unreadable: rotation keeps old kids until data is re-encrypted.
    expect(() => new MoneyCipher(keyring(`k2:${key()}`)).decrypt(ALICE, GROSS_2024, sealed)).toThrow(/unknown key id/);
  });

  it("does not open one account's ciphertext with another account's subkey", () => {
    const cipher = new MoneyCipher(ephemeralKeyring());
    const sealed = cipher.encrypt(ALICE, GROSS_2024, 30_000_000);
    expect(() => cipher.decrypt(BOB, GROSS_2024, sealed)).toThrow(/authentication/);
  });

  it.each<[string, MoneyField]>([
    ['another row', { ...GROSS_2024, row: '2023' }],
    ['another column', { ...GROSS_2024, column: 'net_actual' }],
    ['another table', { ...GROSS_2024, table: 'salary_changes' }],
  ])('does not open a ciphertext moved to %s (associated data)', (_name, field) => {
    const cipher = new MoneyCipher(ephemeralKeyring());
    const sealed = cipher.encrypt(ALICE, GROSS_2024, 30_000_000);
    expect(() => cipher.decrypt(ALICE, field, sealed)).toThrow(/authentication/);
  });

  it('detects tampering with any part', () => {
    const cipher = new MoneyCipher(ephemeralKeyring());
    const sealed = cipher.encrypt(ALICE, GROSS_2024, 30_000_000);
    const [version, kid, iv, tag, data] = sealed.split('.') as [string, string, string, string, string];
    const flip = (part: string): string => {
      const bytes = Buffer.from(part, 'base64url');
      bytes[0] = (bytes[0] ?? 0) ^ 1;
      return bytes.toString('base64url');
    };
    for (const forged of [
      [version, kid, flip(iv), tag, data],
      [version, kid, iv, flip(tag), data],
      [version, kid, iv, tag, flip(data)],
    ]) {
      expect(() => cipher.decrypt(ALICE, GROSS_2024, forged.join('.'))).toThrow(/authentication/);
    }
    expect(() => cipher.decrypt(ALICE, GROSS_2024, `${version}.${kid}.${iv}.${tag}`)).toThrow(/malformed/);
    expect(() => cipher.decrypt(ALICE, GROSS_2024, `${version}.${kid}.AAAA.${tag}.${data}`)).toThrow(/malformed/);
  });
});
