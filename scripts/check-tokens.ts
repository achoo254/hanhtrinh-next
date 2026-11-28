/**
 * `pnpm check:tokens` — design-token guard for the web app, whose light and dark colours live in
 * apps/web/src/styles/tokens.css (on top of the shared tokens of @achoo254/app-shell).
 *
 * 1. Literal scan: apps/web/src (except tokens.css) and apps/web/index.html must not contain colour literals (hex,
 *    rgb()/hsl()/…) or raw px spacing; those live only in tokens.css. Allowlist and ignore marker are documented
 *    in scripts/check-tokens/scan-literals.ts.
 * 2. Dark blocks: the OS-preference block and the data-theme="dark" block hold the same values.
 * 3. Contrast: the text/background pairs of scripts/check-tokens/contrast-pairs.ts meet WCAG 4.5:1 (UI parts
 *    3:1) in both themes; APCA Lc is printed as an advisory value.
 *
 * Exits 1 on any failure, printing `file:line` for literal violations.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APCA_BODY_TEXT_LC, type ContrastResult, evaluatePairs } from './check-tokens/contrast.js';
import { diffDarkBlocks, resolveThemes } from './check-tokens/parse-tokens.js';
import { findLiteralViolations, type LiteralViolation } from './check-tokens/scan-literals.js';
import { TOKENS_FILE } from './check-tokens/tokens-file.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'apps/web');
const WEB_SRC = path.join(WEB, 'src');
const EXTRA_FILES = [path.join(WEB, 'index.html')];
const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.css']);

async function listSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return listSourceFiles(full);
      return SCANNED_EXTENSIONS.has(path.extname(entry.name)) && full !== TOKENS_FILE ? [full] : [];
    }),
  );
  return nested.flat();
}

async function scanLiterals(): Promise<LiteralViolation[]> {
  const sources = await listSourceFiles(WEB_SRC);
  const files = [...sources, ...EXTRA_FILES].sort();
  const results = await Promise.all(files.map(async (file) => findLiteralViolations(await readFile(file, 'utf8'), path.relative(ROOT, file))));
  return results.flat();
}

function formatResult(result: ContrastResult): string {
  const status = result.pass ? 'ok  ' : 'FAIL';
  const ratio = result.ratio.toFixed(2).padStart(5);
  const lc = result.apcaLc.toFixed(1).padStart(6);
  return `  ${status} ${result.theme.padEnd(5)} ${ratio}:1  Lc ${lc}  ${result.fg} on ${result.bg} (${result.kind})`;
}

async function main(): Promise<number> {
  let failed = false;

  const violations = await scanLiterals();
  if (violations.length > 0) {
    failed = true;
    console.error(`✗ ${violations.length} design-token bypass(es) in web (use a token of apps/web/src/styles/tokens.css):`);
    for (const v of violations) console.error(`  ${v.file}:${v.line}  [${v.rule}]  ${v.match}`);
  } else {
    console.log('✓ No colour literals or raw px spacing in web');
  }

  const themes = resolveThemes(await readFile(TOKENS_FILE, 'utf8'));
  const drift = diffDarkBlocks(themes);
  if (drift.length > 0) {
    failed = true;
    console.error('✗ Dark token blocks drifted apart in tokens.css:');
    for (const line of drift) console.error(`  ${line}`);
  } else {
    console.log('✓ Dark blocks (media query and data-theme) are identical');
  }

  const results = [...evaluatePairs('light', themes.light), ...evaluatePairs('dark', themes.dark)];
  const failures = results.filter((r) => !r.pass);
  const lowApca = results.filter((r) => r.pass && r.kind === 'text' && Math.abs(r.apcaLc) < APCA_BODY_TEXT_LC);
  if (failures.length > 0) {
    failed = true;
    console.error(`✗ ${failures.length} contrast pair(s) below WCAG minimum:`);
    for (const r of failures) console.error(formatResult(r));
  } else {
    console.log(`✓ ${results.length} contrast pairs meet WCAG (text 4.5:1, UI 3:1) in light and dark`);
  }
  if (lowApca.length > 0) {
    console.warn(`! Advisory: ${lowApca.length} text pair(s) under APCA Lc ${APCA_BODY_TEXT_LC} (fine for labels/bold text, avoid for long body copy):`);
    for (const r of lowApca) console.warn(formatResult(r));
  }
  return failed ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error('check:tokens crashed:', error);
    process.exitCode = 1;
  },
);
