import { describe, expect, it } from 'vitest';
import { DICTIONARIES, type Locale } from './messages';

const LOCALES: readonly Locale[] = ['vi', 'en', 'zh-CN'];
const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();

describe('dictionaries', () => {
  it('have the same keys in all three languages, none blank', () => {
    const keys = Object.keys(DICTIONARIES.vi).sort();
    for (const locale of LOCALES) {
      const dictionary = DICTIONARIES[locale];
      expect(Object.keys(dictionary).sort(), locale).toEqual(keys);
      for (const key of keys) expect(dictionary[key as keyof typeof dictionary].trim(), `${locale} ${key}`).not.toBe('');
    }
  });

  it('use the same placeholders in every language', () => {
    for (const [key, text] of Object.entries(DICTIONARIES.vi)) {
      for (const locale of LOCALES) {
        const translated = DICTIONARIES[locale][key as keyof typeof DICTIONARIES.vi];
        expect(placeholders(translated), `${locale} ${key}`).toEqual(placeholders(text));
      }
    }
  });
});
