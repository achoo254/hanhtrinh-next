import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_COMFY_URL, loadConfig, parseEnvFile, resolveConfig } from './config';

const TOKEN = 'a'.repeat(40);
let dir: string | null = null;

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});

describe('parseEnvFile', () => {
  it('reads KEY=VALUE lines, skips comments and blanks, strips quotes and CRLF', () => {
    const text = '# agent\r\nHANHTRINH_URL=https://example.test/\r\n\r\nHANHTRINH_AGENT_TOKEN="abc=def"\r\nbroken line\r\n';
    expect(parseEnvFile(text)).toEqual({ HANHTRINH_URL: 'https://example.test/', HANHTRINH_AGENT_TOKEN: 'abc=def' });
  });
});

describe('resolveConfig', () => {
  it('lets env vars win over the file and defaults ComfyUI to the local port', () => {
    const result = resolveConfig(
      { HANHTRINH_URL: 'https://file.test', HANHTRINH_AGENT_TOKEN: TOKEN },
      { HANHTRINH_URL: 'https://env.test/' },
    );
    expect(result).toEqual({
      ok: true,
      config: { servers: [{ name: 'hanhtrinh', serverUrl: 'https://env.test', token: TOKEN }], comfyUrl: DEFAULT_COMFY_URL },
    });
  });

  it('refuses a missing or short token and plain http to a remote server, never echoing the token', () => {
    expect(resolveConfig({ HANHTRINH_URL: 'https://x.test' }, {})).toMatchObject({ ok: false, reason: 'thiếu HANHTRINH_AGENT_TOKEN' });
    const short = resolveConfig({ HANHTRINH_URL: 'https://x.test', HANHTRINH_AGENT_TOKEN: 'short-secret' }, {});
    expect(short.ok).toBe(false);
    expect(JSON.stringify(short)).not.toContain('short-secret');
    expect(resolveConfig({ HANHTRINH_URL: 'http://x.test', HANHTRINH_AGENT_TOKEN: TOKEN }, {}).ok).toBe(false);
    expect(resolveConfig({ HANHTRINH_URL: 'http://127.0.0.1:5336', HANHTRINH_AGENT_TOKEN: TOKEN }, {}).ok).toBe(true);
  });
});

describe('Tiểu Đệ as a second server', () => {
  const hanhtrinh = { HANHTRINH_URL: 'https://h.test', HANHTRINH_AGENT_TOKEN: TOKEN };

  it('adds Tiểu Đệ after Hành Trình when both its values are set', () => {
    const result = resolveConfig({ ...hanhtrinh, TIEUDE_URL: 'https://t.test/', TIEUDE_AGENT_TOKEN: 'b'.repeat(40) }, {});
    expect(result.ok && result.config.servers).toEqual([
      { name: 'hanhtrinh', serverUrl: 'https://h.test', token: TOKEN },
      { name: 'tieude', serverUrl: 'https://t.test', token: 'b'.repeat(40) },
    ]);
  });

  it('refuses half a Tiểu Đệ config instead of silently skipping it', () => {
    expect(resolveConfig({ ...hanhtrinh, TIEUDE_URL: 'https://t.test' }, {})).toMatchObject({ ok: false, reason: 'thiếu TIEUDE_AGENT_TOKEN' });
    expect(resolveConfig({ ...hanhtrinh, TIEUDE_AGENT_TOKEN: TOKEN }, {})).toMatchObject({ ok: false, reason: 'thiếu TIEUDE_URL' });
  });
});

describe('loadConfig', () => {
  it('reads the file named by HANHTRINH_AGENT_ENV', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pc-agent-'));
    const file = join(dir, 'agent.env');
    await writeFile(file, `HANHTRINH_URL=https://file.test\nHANHTRINH_AGENT_TOKEN=${TOKEN}\nCOMFY_URL=http://127.0.0.1:9999/\n`);
    expect(await loadConfig({ HANHTRINH_AGENT_ENV: file })).toEqual({
      ok: true,
      config: { servers: [{ name: 'hanhtrinh', serverUrl: 'https://file.test', token: TOKEN }], comfyUrl: 'http://127.0.0.1:9999' },
    });
  });

  it('reports "chưa cấu hình" causes when the file is missing and env is empty', async () => {
    const result = await loadConfig({ HANHTRINH_AGENT_ENV: join(tmpdir(), 'pc-agent-missing', 'none.env') });
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain('thiếu HANHTRINH_URL');
  });
});
