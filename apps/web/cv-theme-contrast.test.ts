import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluatePairs } from '../../scripts/check-tokens/contrast.js';
import { parseTokenBlocks, resolveThemes, type TokenMap } from '../../scripts/check-tokens/parse-tokens.js';
import { TOKENS_FILE } from '../../scripts/check-tokens/tokens-file.js';

/*
 * The public CV re-points the colour tokens inside `.cv[data-cv-theme]` (tokens.css blocks [4] and [5]), which
 * `pnpm check:tokens` does not read: it checks only the app's light and dark. This holds the CV's paper and ink looks,
 * and the print colours laid over each, to the same text/background pairs.
 */
const css = readFileSync(TOKENS_FILE, 'utf8');
const blocks = parseTokenBlocks(css);
const block = (...context: string[]): TokenMap => {
  const found = blocks.find((b) => b.context.length === context.length && b.context.every((part, i) => part === context[i]));
  if (!found) throw new Error(`tokens.css has no block ${context.join(' ')}`);
  return found.tokens;
};
const layered = (...maps: TokenMap[]): TokenMap => new Map(maps.flatMap((map) => [...map]));

describe('public CV looks', () => {
  // The visitor's dark tokens sit under the CV when their device is dark: each look must override every colour.
  const { light, dark } = resolveThemes(css);
  const print = block('@media print', '.cv[data-cv-theme]');

  for (const theme of ['paper', 'ink']) {
    const own = block(`.cv[data-cv-theme="${theme}"]`);

    it(`${theme} sets every colour token of the app`, () => {
      const colours = [...light.keys()].filter((name) => name.startsWith('--c-'));
      expect(colours.filter((name) => !own.has(name))).toEqual([]);
    });

    it(`${theme} meets WCAG on screen and in print, over light and dark`, () => {
      for (const base of [light, dark]) {
        const screen = layered(base, own);
        const failures = [...evaluatePairs(theme, screen), ...evaluatePairs(`${theme} print`, layered(screen, print))].filter((r) => !r.pass);
        expect(failures).toEqual([]);
      }
    });
  }
});
