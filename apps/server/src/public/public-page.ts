/**
 * The head of index.html for a public CV page: the built SPA's own title, description and Open Graph tags get the
 * CV's values, plus a preview image and a robots tag. Every value is HTML-escaped; the inline theme script and the
 * rest of the document are left exactly as built (its CSP hash must still match).
 */

export interface PageMeta {
  readonly title: string;
  /** Null keeps the app's own description. */
  readonly description: string | null;
  readonly url: string;
  /** Absolute URL of the preview image; null for none. */
  readonly image: string | null;
  readonly indexable: boolean;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}

/** Sets `content` of the meta tag with this `name`/`property` attribute, when the page has one. */
function setMeta(html: string, attribute: 'name' | 'property', key: string, value: string): string {
  const tag = new RegExp(`(<meta ${attribute}="${key}" content=")[^"]*(")`);
  return html.replace(tag, (_match, open: string, close: string) => `${open}${escapeHtml(value)}${close}`);
}

export function injectHead(html: string, meta: PageMeta): string {
  let out = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(meta.title)}</title>`);
  out = setMeta(out, 'property', 'og:title', meta.title);
  out = setMeta(out, 'property', 'og:url', meta.url);
  if (meta.description !== null) {
    out = setMeta(out, 'name', 'description', meta.description);
    out = setMeta(out, 'property', 'og:description', meta.description);
  }
  const extra = [
    meta.indexable ? '' : '<meta name="robots" content="noindex, nofollow" />',
    meta.image ? `<meta property="og:image" content="${escapeHtml(meta.image)}" />` : '',
    `<link rel="canonical" href="${escapeHtml(meta.url)}" />`,
  ].filter(Boolean);
  return out.replace('</head>', `    ${extra.join('\n    ')}\n  </head>`);
}
