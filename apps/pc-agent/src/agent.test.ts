import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Agent } from './agent';
import type { CleanupDirs } from './comfy-cleanup';
import type { ConfigResult } from './config';

const TOKEN = 'test-token-0123456789abcdef0123456789';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const OUTPUT_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);
const OUTPUT_MP4 = Buffer.from('....ftypisom-fake-video');
const SECRET_PROMPT = 'portrait of a person in a red scarf';

interface Recorded {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

type Handler = (req: Recorded, res: ServerResponse) => void;

const servers: Server[] = [];

async function serve(handler: Handler, log: Recorded[]): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const rec: Recorded = { method: req.method ?? '', path: url.pathname, query: url.searchParams, headers: req.headers, body: Buffer.concat(chunks) };
      log.push(rec);
      handler(rec, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A port nothing listens on: bind, read the port, close. */
async function closedUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

interface ComfyOptions {
  devices?: unknown[];
  busy?: boolean;
  /** Answer of POST /prompt; default queues prompt "p1". */
  promptAnswer?: { status: number; body: unknown };
  /** History polls before the prompt completes; Infinity never completes. */
  pollsUntilDone?: number;
  output?: { filename: string; bytes: Buffer };
  /** Answer of /upload/image; default a bare `uploaded.png`. */
  uploaded?: { name: string; subfolder: string };
}

async function fakeComfy(opts: ComfyOptions = {}): Promise<{ url: string; log: Recorded[] }> {
  const log: Recorded[] = [];
  let running: string | null = null;
  let polls = 0;
  const output = opts.output ?? { filename: 'klein-edit_00001_.png', bytes: OUTPUT_PNG };
  const url = await serve((req, res) => {
    if (req.path === '/system_stats') {
      return json(res, 200, { system: {}, devices: opts.devices ?? [{ name: 'cuda:0 GPU', type: 'cuda', index: 0 }] });
    }
    if (req.path === '/queue' && req.method === 'GET') {
      const busy = opts.busy ? [[1, 'someone-else', {}, {}, []]] : [];
      return json(res, 200, { queue_running: running ? [[2, running, {}, {}, []]] : busy, queue_pending: [] });
    }
    if (req.path === '/upload/image') return json(res, 200, { ...(opts.uploaded ?? { name: 'uploaded.png', subfolder: '' }), type: 'input' });
    if (req.path === '/prompt') {
      const answer = opts.promptAnswer ?? { status: 200, body: { prompt_id: 'p1', number: 1, node_errors: {} } };
      const body = answer.body as { prompt_id?: string };
      if (answer.status === 200 && body.prompt_id) running = body.prompt_id;
      return json(res, answer.status, answer.body);
    }
    if (req.path === '/history/p1') {
      polls += 1;
      if (polls <= (opts.pollsUntilDone ?? 1)) return json(res, 200, {});
      running = null;
      return json(res, 200, {
        p1: {
          status: { status_str: 'success', completed: true, messages: [] },
          outputs: { '9': { images: [{ filename: output.filename, subfolder: 'artgen', type: 'output' }] } },
        },
      });
    }
    if (req.path === '/view') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(output.bytes);
    }
    if (req.path === '/interrupt' || req.path === '/free' || req.path === '/queue') {
      running = null;
      return json(res, 200, {});
    }
    json(res, 404, {});
  }, log);
  return { url, log };
}

interface ApiOptions {
  job?: Record<string, unknown>;
  heartbeatStatus?: number;
  resultStatus?: number;
}

async function fakeApi(opts: ApiOptions = {}): Promise<{ url: string; log: Recorded[] }> {
  const log: Recorded[] = [];
  let handedOut = false;
  let base = '';
  const jobId = typeof opts.job?.id === 'string' ? opts.job.id : 'job-1';
  base = await serve((req, res) => {
    const authed = req.headers.authorization === `Bearer ${TOKEN}`;
    if (req.path === '/api/agent/claim') {
      if (!authed) return json(res, 401, { error: 'unauthorized' });
      if (handedOut) {
        res.writeHead(204);
        return res.end();
      }
      handedOut = true;
      return json(res, 200, {
        job: {
          id: 'job-1',
          attempt: 2,
          kind: 'image',
          workflow: 'klein-edit',
          prompt: SECRET_PROMPT,
          seed: 4242,
          width: 768,
          height: 1024,
          frames: null,
          inputUrl: `${base}/api/agent/inputs/${jobId}?attempt=2&exp=1&sig=abc`,
          leaseUntil: new Date(Date.now() + 900_000).toISOString(),
          ...opts.job,
        },
      });
    }
    if (req.path === `/api/agent/inputs/${jobId}`) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }
    if (!authed) return json(res, 401, { error: 'unauthorized' });
    if (req.path === `/api/agent/jobs/${jobId}/heartbeat`) {
      const status = opts.heartbeatStatus ?? 200;
      return json(res, status, status === 409 ? { error: 'lease-lost' } : { leaseUntil: new Date().toISOString() });
    }
    if (req.path === `/api/agent/jobs/${jobId}/result` && opts.resultStatus !== undefined) {
      return json(res, opts.resultStatus, { error: 'storage' });
    }
    if (req.path === `/api/agent/jobs/${jobId}/result` || req.path === `/api/agent/jobs/${jobId}/fail`) {
      res.writeHead(204);
      return res.end();
    }
    json(res, 404, {});
  }, log);
  return { url: base, log };
}

function agentFor(serverUrl: string, comfyUrl: string, heartbeatMs = 60_000, cleanupDirs: CleanupDirs | null = null): Agent {
  const config: ConfigResult = { ok: true, config: { servers: [{ name: 'hanhtrinh', serverUrl, token: TOKEN }], comfyUrl } };
  return new Agent({ loadConfig: async () => config, cleanupDirs, timings: { heartbeatMs, comfyPollMs: 10 } });
}

const paths = (log: Recorded[]): string[] => log.map((r) => r.path);

/** Hành Trình first, then Tiểu Đệ, like an env file with both apps set. */
function twoServerAgent(hanhtrinhUrl: string, tieudeUrl: string, comfyUrl: string): Agent {
  const config: ConfigResult = {
    ok: true,
    config: {
      servers: [
        { name: 'hanhtrinh', serverUrl: hanhtrinhUrl, token: TOKEN },
        { name: 'tieude', serverUrl: tieudeUrl, token: TOKEN },
      ],
      comfyUrl,
    },
  };
  return new Agent({ loadConfig: async () => config, cleanupDirs: null, timings: { heartbeatMs: 60_000, comfyPollMs: 10 } });
}

describe('Agent with two servers', () => {
  it('draws the second server\'s job when the first has none, under that server\'s input name', async () => {
    const comfy = await fakeComfy();
    const idleLog: Recorded[] = [];
    const idle = await serve((_req, res) => {
      res.writeHead(204);
      res.end();
    }, idleLog);
    const tieude = await fakeApi();
    const agent = twoServerAgent(idle, tieude.url, comfy.url);

    expect(await agent.tick()).toBe('worked');
    expect(paths(idleLog)).toEqual(['/api/agent/claim']);
    expect(comfy.log.find((r) => r.path === '/upload/image')?.body.includes('tieude-job-1-2.png')).toBe(true);
    expect(paths(tieude.log)).toContain('/api/agent/jobs/job-1/result');

    // The next tick asks Tiểu Đệ first, then Hành Trình: both idle now.
    expect(await agent.tick()).toBe('no-job');
    expect(paths(idleLog)).toEqual(['/api/agent/claim', '/api/agent/claim']);
  });

  it('still serves one server while the other cannot be reached', async () => {
    const comfy = await fakeComfy();
    const tieude = await fakeApi();
    const agent = twoServerAgent(await closedUrl(), tieude.url, comfy.url);

    expect(await agent.tick()).toBe('worked');
    expect(agent.status().lastError).toBeNull(); // the drawn job clears it
  });
});

describe('Agent.tick', () => {
  it('draws an image job and uploads the PNG ComfyUI saved', async () => {
    const comfy = await fakeComfy();
    const api = await fakeApi();
    const agent = agentFor(api.url, comfy.url);

    expect(await agent.tick()).toBe('worked');

    const input = api.log.find((r) => r.path === '/api/agent/inputs/job-1');
    expect(input?.headers.authorization).toBeUndefined(); // the signed URL is fetched without the token
    const upload = comfy.log.find((r) => r.path === '/upload/image');
    expect(upload?.body.includes(PNG)).toBe(true);

    const prompt = comfy.log.find((r) => r.path === '/prompt');
    const graph = (JSON.parse(prompt?.body.toString() ?? '{}') as { prompt: Record<string, { inputs: Record<string, unknown> }> }).prompt;
    expect(graph['74']?.inputs.text).toBe(SECRET_PROMPT);
    expect(graph['73']?.inputs.noise_seed).toBe(4242);
    expect(graph['66']?.inputs.width).toBe(768);
    expect(graph['62']?.inputs.height).toBe(1024);
    expect(graph['81']?.inputs.image).toBe('uploaded.png');

    const view = comfy.log.find((r) => r.path === '/view');
    expect(view?.query.get('filename')).toBe('klein-edit_00001_.png');
    expect(view?.query.get('subfolder')).toBe('artgen');

    const result = api.log.find((r) => r.path === '/api/agent/jobs/job-1/result');
    expect(result?.query.get('attempt')).toBe('2');
    expect(result?.headers['content-type']).toBe('image/png');
    expect(result?.body.equals(OUTPUT_PNG)).toBe(true);
    expect(paths(api.log)).not.toContain('/api/agent/jobs/job-1/fail');
    expect(paths(comfy.log)).not.toContain('/free'); // only video jobs unload models first

    const status = agent.status();
    expect(status).toMatchObject({ ok: true, configured: true, comfy: 'up', job: null, lastError: null });
    expect(status.lastPollAt).not.toBeNull();

    expect(await agent.tick()).toBe('no-job'); // 204 on the next claim
  });

  it('draws a clip job with frames and uploads it as video/mp4', async () => {
    const comfy = await fakeComfy({ output: { filename: 'wan_00001_.mp4', bytes: OUTPUT_MP4 } });
    const api = await fakeApi({ job: { kind: 'clip', workflow: 'wan-i2v', frames: 49, width: 480, height: 832 } });

    expect(await agentFor(api.url, comfy.url).tick()).toBe('worked');

    const prompt = comfy.log.find((r) => r.path === '/prompt');
    const graph = (JSON.parse(prompt?.body.toString() ?? '{}') as { prompt: Record<string, { inputs: Record<string, unknown> }> }).prompt;
    expect(graph['12']?.inputs.length).toBe(49);
    expect(graph['1']?.inputs.image).toBe('uploaded.png');
    expect(paths(comfy.log).indexOf('/free')).toBeLessThan(paths(comfy.log).indexOf('/prompt'));
    const result = api.log.find((r) => r.path === '/api/agent/jobs/job-1/result');
    expect(result?.headers['content-type']).toBe('video/mp4');
    expect(result?.body.equals(OUTPUT_MP4)).toBe(true);
  });

  it('does not claim while ComfyUI is down', async () => {
    const api = await fakeApi();
    const agent = agentFor(api.url, await closedUrl());

    expect(await agent.tick()).toBe('comfy-not-ready');
    expect(api.log).toHaveLength(0);
    expect(agent.status()).toMatchObject({ comfy: 'down', lastPollAt: null });
  });

  it('does not claim while ComfyUI runs someone else’s work', async () => {
    const comfy = await fakeComfy({ busy: true });
    const api = await fakeApi();
    const agent = agentFor(api.url, comfy.url);

    expect(await agent.tick()).toBe('comfy-not-ready');
    expect(api.log).toHaveLength(0);
    expect(agent.status().comfy).toBe('busy');
  });

  it('does not claim when ComfyUI has no CUDA device (no CPU fallback)', async () => {
    const comfy = await fakeComfy({ devices: [{ name: 'cpu', type: 'cpu' }] });
    const api = await fakeApi();
    const agent = agentFor(api.url, comfy.url);

    expect(await agent.tick()).toBe('comfy-not-ready');
    expect(api.log).toHaveLength(0);
    expect(agent.status().comfy).toBe('no-gpu');
  });

  it('drops the job without a result or a fail when the heartbeat says lease-lost', async () => {
    const comfy = await fakeComfy({ pollsUntilDone: Number.POSITIVE_INFINITY });
    const api = await fakeApi({ heartbeatStatus: 409 });
    const agent = agentFor(api.url, comfy.url, 50);

    expect(await agent.tick()).toBe('worked');

    expect(paths(api.log)).toContain('/api/agent/jobs/job-1/heartbeat');
    expect(paths(api.log)).not.toContain('/api/agent/jobs/job-1/result');
    expect(paths(api.log)).not.toContain('/api/agent/jobs/job-1/fail');
    expect(paths(comfy.log)).toContain('/interrupt'); // our running prompt is stopped, the GPU is freed
    expect(paths(comfy.log)).not.toContain('/view');
    expect(agent.status().job).toBeNull();
    expect(agent.status().lastError).toContain('lease-lost');
  });

  it('reports a ComfyUI node error through /fail without the prompt', async () => {
    const comfy = await fakeComfy({
      promptAnswer: {
        status: 400,
        body: {
          error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation' },
          node_errors: {
            '74': {
              class_type: 'CLIPTextEncode',
              errors: [{ type: 'value_not_valid', message: 'Value not valid', details: SECRET_PROMPT, extra_info: { input_name: 'text' } }],
            },
          },
        },
      },
    });
    const api = await fakeApi();
    const agent = agentFor(api.url, comfy.url);

    expect(await agent.tick()).toBe('worked');

    const fail = api.log.find((r) => r.path === '/api/agent/jobs/job-1/fail');
    expect(fail?.query.get('attempt')).toBe('2');
    expect(fail?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    const error = (JSON.parse(fail?.body.toString() ?? '{}') as { error: string }).error;
    expect(error).toContain('queue prompt');
    expect(error).toContain('rejected node 74 (CLIPTextEncode)');
    expect(error).not.toContain(SECRET_PROMPT);
    expect(paths(api.log)).not.toContain('/api/agent/jobs/job-1/result');
    expect(paths(comfy.log)).not.toContain('/history/p1');
    expect(agent.status().lastError).toContain('rejected node 74');
  });

  it('fails a job whose input URL points away from the configured server', async () => {
    const comfy = await fakeComfy();
    const api = await fakeApi({ job: { inputUrl: 'http://127.0.0.1:1/elsewhere' } });

    expect(await agentFor(api.url, comfy.url).tick()).toBe('worked');

    const fail = api.log.find((r) => r.path === '/api/agent/jobs/job-1/fail');
    expect((JSON.parse(fail?.body.toString() ?? '{}') as { error: string }).error).toBe('job field inputUrl invalid');
    expect(paths(comfy.log)).not.toContain('/upload/image');
  });

  it('stays unconfigured and never polls without a config', async () => {
    const agent = new Agent({ loadConfig: async () => ({ ok: false, reason: 'thiếu HANHTRINH_URL' }), cleanupDirs: null });

    expect(await agent.tick()).toBe('not-configured');
    expect(agent.status()).toMatchObject({ configured: false, job: null });
    expect(agent.status().lastError).toContain('chưa cấu hình');
  });
});

describe('Agent cleanup of ComfyUI files', () => {
  const JOB_ID = '3f2b6c1e-8a4d-4e7b-9c0f-1a2b3c4d5e6f';
  const INPUT_NAME = `hanhtrinh-${JOB_ID}-2.png`;
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
  });

  /** A fake ComfyUI tree: our output and input, plus a file another tool saved under the same prefix. */
  async function comfyTree(): Promise<CleanupDirs> {
    const root = await mkdtemp(path.join(tmpdir(), 'pc-agent-agent-cleanup-'));
    roots.push(root);
    const outputDir = path.join(root, 'output', 'artgen');
    const inputDir = path.join(root, 'input');
    await mkdir(outputDir, { recursive: true });
    await mkdir(inputDir, { recursive: true });
    await writeFile(path.join(outputDir, 'klein-edit_00627_.png'), OUTPUT_PNG);
    await writeFile(path.join(outputDir, 'klein-edit_00001_.png'), OUTPUT_PNG);
    await writeFile(path.join(inputDir, INPUT_NAME), PNG);
    return { outputDir, inputDir };
  }

  const comfyForJob = (): Promise<{ url: string; log: Recorded[] }> =>
    fakeComfy({ output: { filename: 'klein-edit_00627_.png', bytes: OUTPUT_PNG }, uploaded: { name: INPUT_NAME, subfolder: '' } });

  it('deletes the job output and input after the result is uploaded, and nothing else', async () => {
    const dirs = await comfyTree();
    const comfy = await comfyForJob();
    const api = await fakeApi({ job: { id: JOB_ID } });

    expect(await agentFor(api.url, comfy.url, 60_000, dirs).tick()).toBe('worked');

    expect(paths(api.log)).toContain(`/api/agent/jobs/${JOB_ID}/result`);
    expect(await readdir(dirs.outputDir)).toEqual(['klein-edit_00001_.png']);
    expect(await readdir(dirs.inputDir)).toEqual([]);
  });

  it('deletes the input and the outputs its /history lists when the job fails after drawing', async () => {
    const dirs = await comfyTree();
    const comfy = await comfyForJob();
    const api = await fakeApi({ job: { id: JOB_ID }, resultStatus: 500 });

    expect(await agentFor(api.url, comfy.url, 60_000, dirs).tick()).toBe('worked');

    expect(paths(api.log)).toContain(`/api/agent/jobs/${JOB_ID}/fail`);
    expect(await readdir(dirs.outputDir)).toEqual(['klein-edit_00001_.png']);
    expect(await readdir(dirs.inputDir)).toEqual([]);
  });

  it('deletes the input, and no output, when ComfyUI refuses the prompt', async () => {
    const dirs = await comfyTree();
    const comfy = await fakeComfy({
      uploaded: { name: INPUT_NAME, subfolder: '' },
      promptAnswer: { status: 400, body: { error: { type: 'prompt_outputs_failed_validation' }, node_errors: {} } },
    });
    const api = await fakeApi({ job: { id: JOB_ID } });

    expect(await agentFor(api.url, comfy.url, 60_000, dirs).tick()).toBe('worked');

    expect(paths(api.log)).toContain(`/api/agent/jobs/${JOB_ID}/fail`);
    expect(paths(comfy.log)).not.toContain('/history/p1');
    expect((await readdir(dirs.outputDir)).sort()).toEqual(['klein-edit_00001_.png', 'klein-edit_00627_.png']);
    expect(await readdir(dirs.inputDir)).toEqual([]);
  });

  it('deletes only the input when the lease is lost mid-drawing', async () => {
    const dirs = await comfyTree();
    const comfy = await fakeComfy({ pollsUntilDone: Number.POSITIVE_INFINITY, uploaded: { name: INPUT_NAME, subfolder: '' } });
    const api = await fakeApi({ job: { id: JOB_ID }, heartbeatStatus: 409 });

    expect(await agentFor(api.url, comfy.url, 50, dirs).tick()).toBe('worked');

    expect(paths(api.log)).not.toContain(`/api/agent/jobs/${JOB_ID}/fail`);
    expect((await readdir(dirs.outputDir)).sort()).toEqual(['klein-edit_00001_.png', 'klein-edit_00627_.png']);
    expect(await readdir(dirs.inputDir)).toEqual([]);
  });

  it('deletes nothing it was not told the name of when the input upload fails', async () => {
    const dirs = await comfyTree();
    const comfy = await fakeComfy({ uploaded: { name: '', subfolder: '' } });
    const api = await fakeApi({ job: { id: JOB_ID } });

    expect(await agentFor(api.url, comfy.url, 60_000, dirs).tick()).toBe('worked');

    expect(paths(api.log)).toContain(`/api/agent/jobs/${JOB_ID}/fail`);
    expect((await readdir(dirs.outputDir)).sort()).toEqual(['klein-edit_00001_.png', 'klein-edit_00627_.png']);
    expect(await readdir(dirs.inputDir)).toEqual([INPUT_NAME]);
  });

  it('keeps every file when cleanup is off', async () => {
    const dirs = await comfyTree();
    const comfy = await comfyForJob();
    const api = await fakeApi({ job: { id: JOB_ID } });

    expect(await agentFor(api.url, comfy.url, 60_000, null).tick()).toBe('worked');

    expect((await readdir(dirs.outputDir)).sort()).toEqual(['klein-edit_00001_.png', 'klein-edit_00627_.png']);
    expect(await readdir(dirs.inputDir)).toEqual([INPUT_NAME]);
  });
});
