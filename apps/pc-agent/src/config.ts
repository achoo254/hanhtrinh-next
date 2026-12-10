// Agent configuration: KEY=VALUE lines from the env file on the PC, with process env vars on top.
import { readFile } from 'node:fs/promises';

export const DEFAULT_ENV_FILE = 'C:\\AI\\hanhtrinh-agent.env';
export const DEFAULT_COMFY_URL = 'http://127.0.0.1:8188';
const MIN_TOKEN_LENGTH = 32;

/** The apps whose drawing queue this agent serves; the name prefixes their env vars and the ComfyUI input files. */
export const SERVER_NAMES = ['hanhtrinh', 'tieude'] as const;
export type ServerName = (typeof SERVER_NAMES)[number];

export interface ServerTarget {
  name: ServerName;
  /** Server origin, no trailing slash. */
  serverUrl: string;
  token: string;
}

export interface AgentConfig {
  /** Hành Trình first; Tiểu Đệ only when its URL and token are set. */
  servers: ServerTarget[];
  /** ComfyUI base URL, no trailing slash. */
  comfyUrl: string;
}

/** `HANHTRINH_URL` / `TIEUDE_AGENT_TOKEN`… */
export function envKey(name: ServerName, what: 'URL' | 'AGENT_TOKEN'): string {
  return `${name.toUpperCase()}_${what}`;
}

export type ConfigResult = { ok: true; config: AgentConfig } | { ok: false; reason: string };

/** Parses `KEY=VALUE` lines; blank lines and `#` comments are skipped, surrounding quotes are dropped. */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

/** An http(s) URL without path, query or trailing slash; plain http only for the local machine. */
function normalizeBaseUrl(value: string, allowRemoteHttp: boolean): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (local || allowRemoteHttp))) return null;
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** One server's URL and token, or why they are wrong. Never puts the token in the reason. */
function resolveServer(name: ServerName, pick: (key: string) => string): { ok: true; server: ServerTarget } | { ok: false; reason: string } {
  const urlKey = envKey(name, 'URL');
  const tokenKey = envKey(name, 'AGENT_TOKEN');
  const rawServer = pick(urlKey);
  const token = pick(tokenKey);
  if (rawServer === '') return { ok: false, reason: `thiếu ${urlKey}` };
  const serverUrl = normalizeBaseUrl(rawServer, false);
  if (serverUrl === null) return { ok: false, reason: `${urlKey} không hợp lệ (cần https://…)` };
  if (token === '') return { ok: false, reason: `thiếu ${tokenKey}` };
  if (token.length < MIN_TOKEN_LENGTH || /\s/.test(token)) {
    return { ok: false, reason: `${tokenKey} không hợp lệ (cần ≥ ${MIN_TOKEN_LENGTH} ký tự, không khoảng trắng)` };
  }
  return { ok: true, server: { name, serverUrl, token } };
}

/**
 * Builds the config from file values and env vars (env wins). Hành Trình is required; Tiểu Đệ is optional, but once
 * either of its two values is set both must be right.
 */
export function resolveConfig(fileValues: Record<string, string>, env: NodeJS.ProcessEnv): ConfigResult {
  const pick = (key: string): string => (env[key] ?? fileValues[key] ?? '').trim();
  const servers: ServerTarget[] = [];
  for (const name of SERVER_NAMES) {
    const optional = name !== 'hanhtrinh';
    if (optional && pick(envKey(name, 'URL')) === '' && pick(envKey(name, 'AGENT_TOKEN')) === '') continue;
    const server = resolveServer(name, pick);
    if (!server.ok) return server;
    servers.push(server.server);
  }
  const rawComfy = pick('COMFY_URL') || DEFAULT_COMFY_URL;
  // ComfyUI may sit on another machine of a private network, published over plain http.
  const comfyUrl = normalizeBaseUrl(rawComfy, true);
  if (comfyUrl === null) return { ok: false, reason: 'COMFY_URL không hợp lệ' };
  return { ok: true, config: { servers, comfyUrl } };
}

/** Reads the env file (a missing file is not an error: env vars alone may configure the agent). */
export async function loadConfig(env: NodeJS.ProcessEnv = process.env): Promise<ConfigResult> {
  const path = env.HANHTRINH_AGENT_ENV?.trim() || DEFAULT_ENV_FILE;
  let fileValues: Record<string, string> = {};
  try {
    fileValues = parseEnvFile(await readFile(path, 'utf8'));
  } catch (err) {
    if (!isNotFound(err)) {
      return { ok: false, reason: `không đọc được ${path}: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
  const result = resolveConfig(fileValues, env);
  if (!result.ok) return { ok: false, reason: `${result.reason} (file ${path} hoặc biến môi trường)` };
  return result;
}

function isNotFound(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT';
}
