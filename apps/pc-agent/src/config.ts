// Agent configuration: KEY=VALUE lines from the env file on the PC, with process env vars on top.
import { readFile } from 'node:fs/promises';

export const DEFAULT_ENV_FILE = 'C:\\AI\\hanhtrinh-agent.env';
export const DEFAULT_COMFY_URL = 'http://127.0.0.1:8188';
const MIN_TOKEN_LENGTH = 32;

export interface AgentConfig {
  /** Server origin, no trailing slash. */
  serverUrl: string;
  token: string;
  /** ComfyUI base URL, no trailing slash. */
  comfyUrl: string;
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

/** Builds the config from file values and env vars (env wins). Never puts the token in the reason. */
export function resolveConfig(fileValues: Record<string, string>, env: NodeJS.ProcessEnv): ConfigResult {
  const pick = (key: string): string => (env[key] ?? fileValues[key] ?? '').trim();
  const rawServer = pick('HANHTRINH_URL');
  const token = pick('HANHTRINH_AGENT_TOKEN');
  const rawComfy = pick('COMFY_URL') || DEFAULT_COMFY_URL;
  if (rawServer === '') return { ok: false, reason: 'thiếu HANHTRINH_URL' };
  const serverUrl = normalizeBaseUrl(rawServer, false);
  if (serverUrl === null) return { ok: false, reason: 'HANHTRINH_URL không hợp lệ (cần https://…)' };
  if (token === '') return { ok: false, reason: 'thiếu HANHTRINH_AGENT_TOKEN' };
  if (token.length < MIN_TOKEN_LENGTH || /\s/.test(token)) {
    return { ok: false, reason: `HANHTRINH_AGENT_TOKEN không hợp lệ (cần ≥ ${MIN_TOKEN_LENGTH} ký tự, không khoảng trắng)` };
  }
  // ComfyUI may sit on another machine of a private network, published over plain http.
  const comfyUrl = normalizeBaseUrl(rawComfy, true);
  if (comfyUrl === null) return { ok: false, reason: 'COMFY_URL không hợp lệ' };
  return { ok: true, config: { serverUrl, token, comfyUrl } };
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
