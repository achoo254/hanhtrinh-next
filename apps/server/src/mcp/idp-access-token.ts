/**
 * The IdP's access tokens for this app's MCP resource (RFC 9068 JWTs, auth-next docs/integration-guide.md §3), as the
 * Tunelo AI agent (client `tunelo-agent`) presents them: ES256 only, `typ: at+jwt` (an ID token or a logout token
 * never passes), issued by our IdP for exactly `{PUBLIC_URL}/mcp`, not expired, with a `sub`. The signature is checked
 * against the IdP's JWKS by auth/idp-signature.ts; this file reads the header and the claims, and maps the IdP scopes
 * onto the personal tokens' scopes. A token is never logged.
 */
import { decodeJws, type IdpSignature } from '../auth/idp-signature';
import type { TokenScope } from './personal-tokens';

/** The scopes a client asks the IdP for: reading only, and reading plus writing. */
export const IDP_READ_SCOPE = 'ht:read';
export const IDP_WRITE_SCOPE = 'ht:write';
export const IDP_SCOPES: readonly string[] = [IDP_READ_SCOPE, IDP_WRITE_SCOPE];
/** Only the owner's machine asks for it: it lets the token hand over security news and do nothing else. */
export const IDP_INTEL_SCOPE = 'ht:intel';

/** Tolerance for clock differences between the IdP and this server. */
const CLOCK_SKEW_S = 30;
const MAX_SUBJECT_CHARS = 255;
const ACCESS_TOKEN_TYPES = new Set(['at+jwt', 'application/at+jwt']);

/** A verified access token: the IdP account it acts for and the scopes it carries. */
export interface IdpAccessToken {
  readonly subject: string;
  readonly scopes: ReadonlySet<string>;
}

/** `invalid` answers 401 `invalid_token`; `unavailable` 503 (the IdP's keys cannot be read). */
export type IdpTokenCheck = { readonly kind: 'ok'; readonly token: IdpAccessToken } | { readonly kind: 'invalid' } | { readonly kind: 'unavailable' };

function audienceHolds(aud: unknown, resource: string): boolean {
  return aud === resource || (Array.isArray(aud) && aud.includes(resource));
}

/** The claims' `scope` (space-separated, RFC 9068 §2.2.3); absent is none, anything but a string is refused. */
function scopesOf(scope: unknown): Set<string> | null {
  if (scope === undefined) return new Set();
  if (typeof scope !== 'string') return null;
  return new Set(scope.split(' ').filter((s) => s !== ''));
}

/** Checks `raw` as an access token for `expect.resource` issued by `expect.issuer`. */
export async function verifyIdpAccessToken(signature: IdpSignature, raw: string, expect: { issuer: string; resource: string }, nowMs: number): Promise<IdpTokenCheck> {
  const jws = decodeJws(raw);
  if (!jws || jws.header.alg !== 'ES256') return { kind: 'invalid' };
  const typ = jws.header.typ;
  if (typeof typ !== 'string' || !ACCESS_TOKEN_TYPES.has(typ.toLowerCase())) return { kind: 'invalid' };
  let claims: Record<string, unknown> | null;
  try {
    claims = await signature.verifiedPayload(jws);
  } catch {
    return { kind: 'unavailable' };
  }
  if (!claims) return { kind: 'invalid' };
  if (claims.iss !== expect.issuer || !audienceHolds(claims.aud, expect.resource)) return { kind: 'invalid' };
  const nowS = Math.floor(nowMs / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_S <= nowS) return { kind: 'invalid' };
  if (typeof claims.nbf === 'number' && claims.nbf - CLOCK_SKEW_S > nowS) return { kind: 'invalid' };
  const { sub } = claims;
  if (typeof sub !== 'string' || sub === '' || sub.length > MAX_SUBJECT_CHARS) return { kind: 'invalid' };
  const scopes = scopesOf(claims.scope);
  if (!scopes) return { kind: 'invalid' };
  return { kind: 'ok', token: { subject: sub, scopes } };
}

/** The personal-token scope an IdP token amounts to: `ht:write` (with or without `ht:read`) writes; null without either. */
export function tokenScopeOf(scopes: ReadonlySet<string>): TokenScope | null {
  if (scopes.has(IDP_WRITE_SCOPE)) return 'read_write';
  if (scopes.has(IDP_READ_SCOPE)) return 'read';
  return null;
}
