import { describe, expect, it } from 'vitest';
import { LOCALES, translator } from '../i18n';
import { artFailureMessage } from './art-error-message';

describe('artFailureMessage', () => {
  it.each(LOCALES)('names each failure the person can act on in %s, and the generic retry for the rest', (locale) => {
    const t = translator(locale);
    const generic = t('art.failed');
    const specific = ['ai-key-rejected', 'ai-quota', 'ai-refused', 'ai-bad-request', 'ai-timeout', 'ai-bad-response', 'ai-key-missing', 'pc-not-allowed'].map((code) => artFailureMessage(code, t));
    for (const message of specific) expect(message).not.toBe(generic);
    expect(new Set(specific).size).toBe(specific.length);
    expect(artFailureMessage('ai-error', t)).toBe(generic);
    expect(artFailureMessage(null, t)).toBe(generic);
  });
});
