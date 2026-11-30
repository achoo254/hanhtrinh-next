import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ephemeralKeyring, parseKeyring, type Keyring } from './keyring';
import { MoneyCipher } from './money-cipher';
import { SecretCipher } from './secret-cipher';
import { isSealedText, sealedTextKeyId, TextCipher, TextCipherError, type TextField } from './text-cipher';

const ALICE = randomUUID();
const BOB = randomUUID();
const FIELD: TextField = { table: 'journal_entries', column: 'content', row: randomUUID() };
const TEXT = 'Sếp khen bản thiết kế 🎉\nnghỉ một hôm';

function keyring(value: string): Keyring {
  const parsed = parseKeyring(value);
  if (!parsed) throw new Error('bad test keyring');
  return parsed;
}

describe('TextCipher', () => {
  it('round-trips text of any length, with a fresh IV each time, and never stores it in clear', () => {
    const cipher = new TextCipher(ephemeralKeyring());
    for (const text of [TEXT, 'a', 'ế'.repeat(5000)]) {
      const sealed = cipher.encrypt(ALICE, FIELD, text);
      expect(isSealedText(sealed)).toBe(true);
      expect(sealedTextKeyId(sealed)).toBe('ephemeral');
      expect(sealed).not.toBe(cipher.encrypt(ALICE, FIELD, text));
      expect(cipher.decrypt(ALICE, FIELD, sealed)).toBe(text);
    }
    expect(cipher.encrypt(ALICE, FIELD, TEXT)).not.toContain('khen');
    expect(() => cipher.encrypt(ALICE, FIELD, '')).toThrow(TextCipherError);
  });

  it('only opens for the account, table, column and row it was written for, with its key', () => {
    const cipher = new TextCipher(ephemeralKeyring());
    const sealed = cipher.encrypt(ALICE, FIELD, TEXT);
    expect(() => cipher.decrypt(BOB, FIELD, sealed)).toThrow(TextCipherError);
    for (const other of [{ table: 'salary_changes' }, { column: 'note' }, { row: randomUUID() }]) {
      expect(() => cipher.decrypt(ALICE, { ...FIELD, ...other }, sealed)).toThrow(TextCipherError);
    }
    expect(() => new TextCipher(ephemeralKeyring()).decrypt(ALICE, FIELD, sealed)).toThrow(TextCipherError);
  });

  it('detects a change to any part, without echoing the value', () => {
    const cipher = new TextCipher(ephemeralKeyring());
    const parts = cipher.encrypt(ALICE, FIELD, TEXT).split('.');
    for (let i = 0; i < parts.length; i++) {
      const changed = parts.map((part, at) => (at === i ? `${part.startsWith('A') ? 'B' : 'A'}${part.slice(1)}` : part)).join('.');
      expect(() => cipher.decrypt(ALICE, FIELD, changed)).toThrow(TextCipherError);
      expect(() => cipher.decrypt(ALICE, FIELD, changed)).not.toThrow(changed);
    }
  });

  it('keeps old text readable after a rotation and writes with the new key', () => {
    const [first, second] = [randomBytes(32).toString('base64'), randomBytes(32).toString('base64')];
    const old = new TextCipher(keyring(`k1:${first}`)).encrypt(ALICE, FIELD, TEXT);
    const rotated = new TextCipher(keyring(`k2:${second},k1:${first}`));
    expect(rotated.decrypt(ALICE, FIELD, old)).toBe(TEXT);
    expect(sealedTextKeyId(rotated.encrypt(ALICE, FIELD, TEXT))).toBe('k2');
    expect(() => new TextCipher(keyring(`k2:${second}`)).decrypt(ALICE, FIELD, old)).toThrow('unknown key id');
  });

  it('shares no key with the other ciphers of the same keyring', () => {
    const keys = ephemeralKeyring();
    const money = new MoneyCipher(keys).encrypt(ALICE, FIELD, 42);
    expect(() => new TextCipher(keys).decrypt(ALICE, FIELD, money.replace(/^v2\./, 't1.'))).toThrow(TextCipherError);
  });
});

it('isSealedText knows only the exact shape', () => {
  const iv = 'A'.repeat(16);
  const tag = 'B'.repeat(22);
  expect(isSealedText(`t1.k1.${iv}.${tag}.AAAA`)).toBe(true);
  for (const text of ['', 't1.', 't1.k1 is the first key', `v2.k1.${iv}.${tag}.AAAA`, `t1.k1.${iv}A.${tag}.AAAA`, `t1.k1.${iv}.${tag}.`, ` t1.k1.${iv}.${tag}.AAAA`, `t1.k1.${iv}.${tag}.AAAA\n`]) {
    expect(isSealedText(text), JSON.stringify(text)).toBe(false);
    expect(sealedTextKeyId(text)).toBeNull();
  }
});

// Written by the ciphers as they were before they shared sealed-box.ts, with a throwaway key: stored values look like these.
it('opens amounts and secrets stored before the ciphers shared their code', () => {
  const keys = keyring(`g1:${Buffer.alloc(32, 7).toString('base64')}`);
  const account = '11111111-2222-4333-8444-555555555555';
  expect(
    new MoneyCipher(keys).decrypt(account, { table: 'salary_changes', column: 'monthly_salary', row: 'row-1' }, 'v2.g1.mkDpJWI2HXhkxqkA.NY4wNkhbPG6vpxM4TFG1gg.9WgZHRWyAQ74ejx14QWE9g'),
  ).toBe(1_234_567);
  expect(
    new SecretCipher(keys).decrypt(account, { table: 'art_ai_keys', column: 'key_sealed' }, 's1.g1.pmwftbznbUpsdQy8.gze4OoBFFj92zdwkpLA6PA.xfwFis5TZdtwAv9aK_6zhmvenhBRaKdx'),
  ).toBe('sk-sample-not-a-real-key');
});
