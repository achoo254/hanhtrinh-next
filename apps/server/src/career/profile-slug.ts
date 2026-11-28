/**
 * The address of a public CV, `/@slug`. Derived on first visit from the account's name without accents, with a short
 * random suffix when the plain form is taken, reserved or too short; changeable later through PUT /api/profile.
 */
import { randomInt } from 'node:crypto';
import { SLUG_MAX, SLUG_MIN, SLUG_PATTERN } from './schemas';

/** Names that are, or may become, paths or words of the site itself. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'about', 'account', 'admin', 'api', 'app', 'assets', 'auth', 'callback', 'cv', 'dashboard', 'favicon', 'healthz',
  'help', 'icons', 'journal', 'login', 'logout', 'manifest', 'mcp', 'me', 'null', 'privacy', 'profile', 'public',
  'release', 'robots', 'root', 'settings', 'signup', 'sitemap', 'static', 'support', 'system', 'terms', 'undefined',
  'www',
]);

export function isReservedSlug(value: string): boolean {
  return RESERVED_SLUGS.has(value);
}

const SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** Long enough for the base, a hyphen and the longest suffix to fit SLUG_MAX. */
const BASE_MAX = SLUG_MAX - 1 - 8;
const FALLBACK_BASE = 'nguoi-dung';

/** `Trần Thị Đào` → `tran-thi-dao`; whatever cannot be written in [a-z0-9] becomes a single hyphen. */
export function slugBase(name: string | null): string {
  const ascii = (name ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
  const base = ascii
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, BASE_MAX)
    .replace(/^-+|-+$/g, '');
  return base.length >= SLUG_MIN ? base : FALLBACK_BASE;
}

function randomSuffix(length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)];
  return out;
}

/**
 * Slugs to try in order for a name: the plain base when usable, then the base with random suffixes (longer ones last,
 * so a crowded base still finds a free slug).
 */
export function slugCandidates(name: string | null): string[] {
  const base = slugBase(name);
  const plain = base !== FALLBACK_BASE && !isReservedSlug(base) && SLUG_PATTERN.test(base) ? [base] : [];
  const suffixed = [4, 4, 4, 6, 6, 8, 8].map((length) => `${base}-${randomSuffix(length)}`);
  return [...plain, ...suffixed];
}
