/**
 * The MCP endpoint as an OAuth 2.1 resource server of the IdP: the resource `{PUBLIC_URL}/mcp` (the `aud` of every
 * accepted IdP token, auth-next src/oidc/resources.ts), its Protected Resource Metadata (RFC 9728) and the Bearer
 * challenge of a refused request (RFC 6750 §3) pointing at it. Only while sign-in is configured: without an IdP the
 * endpoint takes personal tokens alone and answers the challenge it always did.
 */
import type { Response, Router } from 'express';
import type { AuthConfig, ServerConfig } from '../config';
import { IDP_SCOPES } from './idp-access-token';
import { APP_NAME, SERVER_NAME } from './tool-kit';

export const MCP_PATH = '/mcp';
export const METADATA_PATH = '/.well-known/oauth-protected-resource';
/** RFC 9728 §3.1: the well-known path with the resource's path appended. */
export const MCP_METADATA_PATH = `${METADATA_PATH}${MCP_PATH}`;

export const mcpResourceOf = (config: ServerConfig): string => `${config.publicUrl}${MCP_PATH}`;
const metadataUrlOf = (config: ServerConfig): string => `${config.publicUrl}${MCP_METADATA_PATH}`;

export function protectedResourceMetadata(config: ServerConfig, auth: AuthConfig) {
  return {
    resource: mcpResourceOf(config),
    authorization_servers: [auth.issuer],
    scopes_supported: [...IDP_SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: `${APP_NAME} MCP`,
  };
}

/** Public and readable from any origin: clients discover it before they sign in. Not mounted while sign-in is off. */
export function registerMetadataRoutes(router: Router, config: ServerConfig): void {
  const auth = config.auth;
  if (!auth) return;
  for (const path of [METADATA_PATH, MCP_METADATA_PATH]) {
    router.options(path, (_req, res) => {
      res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': '*' }).status(204).end();
    });
    router.get(path, (_req, res) => {
      res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' }).json(protectedResourceMetadata(config, auth));
    });
  }
}

/** A quoted-string auth-param without the characters it cannot carry as is. */
const quoted = (value: string): string => `"${value.replace(/["\\]/g, '')}"`;

export interface Refusal {
  readonly status: 401 | 403;
  /** Absent for a request without a token (RFC 6750 §3.1). */
  readonly error?: 'invalid_token' | 'insufficient_scope';
  /** The JSON body's `error`. */
  readonly code: string;
  readonly message: string;
}

/**
 * Answers a refused request with its `WWW-Authenticate` challenge and a JSON body `{error, message}`. The realm is
 * always named; the scopes and the metadata URL only while sign-in is configured, so an IdP client can find the IdP.
 */
export function refuse(res: Response, config: ServerConfig, refusal: Refusal): void {
  const params = [`realm=${quoted(SERVER_NAME)}`];
  if (refusal.error) params.push(`error=${quoted(refusal.error)}`);
  if (config.auth) {
    params.push(`scope=${quoted(IDP_SCOPES.join(' '))}`);
    params.push(`resource_metadata=${quoted(metadataUrlOf(config))}`);
  }
  res.set('WWW-Authenticate', `Bearer ${params.join(', ')}`);
  res.status(refusal.status).json({ error: refusal.code, message: refusal.message });
}
