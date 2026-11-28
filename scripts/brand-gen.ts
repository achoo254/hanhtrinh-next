/**
 * `pnpm brand:gen`: everything the platforms derive from the brand, drawn from brand/icon.svg and
 * brand/icon-maskable.svg: brand/generated/ (the web manifest, PNG icons and favicon.ico, through
 * @achoo254/brand writeBrandFiles). The icons are rasterised with the installed Google Chrome through playwright-core
 * (no image library, no browser download). Run after changing an icon or brand.config.json, then commit the files.
 */
import { chromiumRenderer, writeBrandFiles } from '@achoo254/brand/build';
import { chromium } from 'playwright-core';
import { BRAND_GENERATED_DIR, BRAND_ROOT, loadAppBrand, MANIFEST_OPTIONS } from './brand-options.js';

/** The system Google Chrome, in the shape the brand tooling's renderer expects. */
const launcher = { launch: () => chromium.launch({ channel: 'chrome' }) };

async function main(): Promise<void> {
  const written = await writeBrandFiles({
    brand: loadAppBrand(),
    root: BRAND_ROOT,
    generatedDir: BRAND_GENERATED_DIR,
    manifests: MANIFEST_OPTIONS,
    indent: 2,
    renderer: chromiumRenderer(launcher),
  });
  console.log(`Wrote ${written.length} files to brand/generated/`);
}

main().catch((error: unknown) => {
  console.error('brand:gen failed:', error);
  process.exitCode = 1;
});
