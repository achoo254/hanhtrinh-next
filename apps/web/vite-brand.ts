/*
 * Vite plugins of the web app.
 *
 * appBrand: brand assets derived from brand.config.json through @achoo254/brand (manifest, favicon, the SVG and PNG
 * icons made by `pnpm brand:gen`), served in dev and emitted in builds, plus the head tags in index.html. A rebrand is
 * "edit the brand files, pnpm brand:gen, rebuild".
 *
 * themeBootstrap: the shared theme script of @achoo254/app-shell, inline in the <head> before the stylesheets, so
 * `data-theme` is set before the first paint and a dark page never flashes light. It is the only inline script; the
 * CSP of infra/nginx/hanhtrinh.hoandat.com.conf allows exactly this text by its hash (theme-bootstrap.test.ts
 * keeps the two in step).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { themeBootstrapScript } from '@achoo254/app-shell/preferences';
import { FAVICON_ICO, generateManifests, loadBrandConfig, RASTER_ICONS, webIconFiles } from '@achoo254/brand/build';
import { primaryOrigin } from '@achoo254/brand/hosts';
import type { Plugin } from 'vite';
import { MANIFEST_OPTIONS } from '../../scripts/brand-options.ts';

const REPO_ROOT = new URL('../../', import.meta.url);
const BRAND_GENERATED_DIR = new URL('brand/generated/', REPO_ROOT);

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function contentType(file: string): string {
  const dot = file.lastIndexOf('.');
  return (dot >= 0 ? CONTENT_TYPES[file.slice(dot)] : undefined) ?? 'application/octet-stream';
}

/** Serves `files` (URL path without the leading slash → reader) in dev and emits them in builds. */
function servedFiles(name: string, files: ReadonlyMap<string, () => Buffer | string>): Plugin {
  return {
    name,
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0]?.slice(1) ?? '';
        const read = files.get(decodeURIComponent(url));
        if (read === undefined) return next();
        try {
          res.setHeader('Content-Type', contentType(url));
          res.end(read());
        } catch (error) {
          next(error);
        }
      });
    },
    generateBundle() {
      for (const [fileName, read] of files) this.emitFile({ type: 'asset', fileName, source: read() });
    },
  };
}

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (value: string): string => value.replace(/[&<>"]/g, (c) => HTML_ESCAPES[c] ?? c);

/** Placeholder in index.html the brand tags replace. */
export const BRAND_TAGS = '<!-- brand-tags -->';
/** Placeholder in index.html for the inline theme script. */
export const THEME_BOOTSTRAP_MARKER = '<!-- theme-bootstrap -->';
/** The inline theme script (a new app: no theme key of its own from before the shared cookie). */
export const THEME_BOOTSTRAP_SCRIPT = themeBootstrapScript();

/** index.html with its one marker replaced (the build fails when it is missing or doubled). */
function replaceMarker(html: string, marker: string, value: string): string {
  if (html.split(marker).length !== 2) throw new Error(`index.html must contain ${marker} once`);
  return html.replace(marker, value);
}

export function appBrand(): Plugin[] {
  const brand = loadBrandConfig(REPO_ROOT, { require: ['webInstall', 'colors.primary', 'colors.backgroundDark'] });
  const manifest = `${JSON.stringify(generateManifests(brand, MANIFEST_OPTIONS)['web.webmanifest.json'])}\n`;
  const icons = webIconFiles(brand, { root: REPO_ROOT, generatedDir: BRAND_GENERATED_DIR });
  const files = new Map<string, () => Buffer | string>([...icons.map((icon) => [icon.path, () => readFileSync(icon.file)] as const), ['manifest.webmanifest', () => manifest]]);
  const appleTouch = RASTER_ICONS.find((icon) => icon.file.startsWith('apple-touch-icon'));
  const favicon = icons.find((icon) => icon.path.endsWith('.svg'));
  const origin = primaryOrigin(brand);
  const tags = [
    `<title>${escapeHtml(brand.appName)}</title>`,
    `<meta name="description" content="${escapeHtml(brand.description)}" />`,
    `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${brand.colors.background}" />`,
    `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${brand.colors.backgroundDark}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escapeHtml(brand.appName)}" />`,
    `<meta property="og:title" content="${escapeHtml(brand.appName)}" />`,
    `<meta property="og:description" content="${escapeHtml(brand.description)}" />`,
    `<meta property="og:url" content="${origin}/" />`,
    `<meta property="og:locale" content="vi_VN" />`,
    `<link rel="manifest" href="/manifest.webmanifest" />`,
    `<link rel="icon" href="/${FAVICON_ICO}" sizes="16x16 32x32 48x48" />`,
    ...(favicon ? [`<link rel="icon" type="image/svg+xml" href="/${favicon.path}" />`] : []),
    ...(appleTouch ? [`<link rel="apple-touch-icon" href="/${appleTouch.file}" sizes="${appleTouch.size}x${appleTouch.size}" />`] : []),
    `<meta name="apple-mobile-web-app-title" content="${escapeHtml(brand.shortName)}" />`,
  ].join('\n    ');
  return [
    servedFiles('hanhtrinh-brand-files', files),
    {
      name: 'hanhtrinh-head',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          const withTheme = replaceMarker(html, THEME_BOOTSTRAP_MARKER, `<script>${THEME_BOOTSTRAP_SCRIPT}</script>`);
          return replaceMarker(withTheme, BRAND_TAGS, tags);
        },
      },
    },
  ];
}

/** Repo root as a file path (for fs.allow). */
export const REPO_ROOT_PATH = fileURLToPath(REPO_ROOT);
