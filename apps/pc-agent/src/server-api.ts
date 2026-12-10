// Client of the server's agent API (docs/art-queue.md, "API của agent"). The token goes only in the Authorization
// header of these calls; the signed input URL is fetched without it.
import { type ServerTarget, envKey } from './config';
import { JobError, LeaseLostError, isRecord, readBytes, readJson, request } from './http';
import { type WorkflowName, isWorkflowName } from './workflows';

export interface AgentJob {
  id: string;
  attempt: number;
  kind: 'image' | 'clip';
  workflow: WorkflowName;
  prompt: string;
  negative: string | null;
  seed: number;
  width: number;
  height: number;
  frames: number | null;
  inputUrl: string;
}

/** A claim answer: no job, a job, or a job the agent cannot run (still reported back when it has an id). */
export type ClaimResult =
  | { kind: 'none' }
  | { kind: 'job'; job: AgentJob }
  | { kind: 'invalid'; reason: string; ref: { id: string; attempt: number } | null };

export const MAX_INPUT_BYTES = 30 * 1024 * 1024;
export const MAX_RESULT_BYTES = 25 * 1024 * 1024;
const MAX_ERROR_LENGTH = 500;
const MAX_SIDE = 4096;
const CALL_TIMEOUT_MS = 15_000;
const TRANSFER_TIMEOUT_MS = 120_000;

/** A failed call to the server outside a job (claim): logged, retried on the next loop. */
export class ServerError extends Error {
  override name = 'ServerError';
}

const isPositiveInt = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= max;

/** Validates a claimed job at the boundary; the error names the bad field, never its value. */
export function parseClaimedJob(body: unknown, serverUrl: string): ClaimResult {
  const raw = isRecord(body) ? body.job : undefined;
  if (!isRecord(raw)) return { kind: 'invalid', reason: 'claim answer has no job', ref: null };
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(raw.id) ? raw.id : null;
  const attempt = isPositiveInt(raw.attempt, 1000) ? raw.attempt : null;
  if (id === null || attempt === null) return { kind: 'invalid', reason: 'job id or attempt invalid', ref: null };
  const ref = { id, attempt };
  const bad = (field: string): ClaimResult => ({ kind: 'invalid', reason: `job field ${field} invalid`, ref });

  if (raw.kind !== 'image' && raw.kind !== 'clip') return bad('kind');
  if (!isWorkflowName(raw.workflow)) return bad('workflow');
  if ((raw.kind === 'clip') !== (raw.workflow === 'wan-i2v')) return bad('workflow');
  if (typeof raw.prompt !== 'string' || raw.prompt.trim() === '') return bad('prompt');
  if (raw.negative !== undefined && raw.negative !== null && typeof raw.negative !== 'string') return bad('negative');
  const seed = raw.seed;
  if (typeof seed !== 'number' || !Number.isSafeInteger(seed) || seed < 0) return bad('seed');
  if (!isPositiveInt(raw.width, MAX_SIDE)) return bad('width');
  if (!isPositiveInt(raw.height, MAX_SIDE)) return bad('height');
  let frames: number | null = null;
  if (raw.kind === 'clip') {
    if (!isPositiveInt(raw.frames, 1001) || raw.frames % 4 !== 1) return bad('frames');
    frames = raw.frames;
  } else if (raw.frames !== null && raw.frames !== undefined) {
    return bad('frames');
  }
  // The signed URL must point back at the configured server: never fetch an arbitrary address for the server.
  if (typeof raw.inputUrl !== 'string') return bad('inputUrl');
  let inputUrl: URL;
  try {
    inputUrl = new URL(raw.inputUrl);
  } catch {
    return bad('inputUrl');
  }
  if (inputUrl.origin !== new URL(serverUrl).origin) return bad('inputUrl');

  return {
    kind: 'job',
    job: {
      id,
      attempt,
      kind: raw.kind,
      workflow: raw.workflow,
      prompt: raw.prompt,
      negative: typeof raw.negative === 'string' && raw.negative.trim() !== '' ? raw.negative : null,
      seed,
      width: raw.width,
      height: raw.height,
      frames,
      inputUrl: inputUrl.toString(),
    },
  };
}

/** Image type from its first bytes (PNG, JPEG, WebP), or `null`. */
export function sniffImageType(bytes: Uint8Array): { contentType: string; ext: string } | null {
  const at = (i: number): number => bytes[i] ?? -1;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return { contentType: 'image/png', ext: 'png' };
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return { contentType: 'image/jpeg', ext: 'jpg' };
  const ascii = (from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { contentType: 'image/webp', ext: 'webp' };
  return null;
}

/** Content-Type of a ComfyUI output file from its extension, limited to what the server accepts. */
export function resultContentType(filename: string): string | null {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const types: Record<string, string> = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', mp4: 'video/mp4' };
  return types[ext] ?? null;
}

export class ServerClient {
  constructor(private readonly config: ServerTarget) {}

  get name(): ServerTarget['name'] {
    return this.config.name;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.config.token}`, ...extra };
  }

  private jobUrl(job: { id: string; attempt: number }, action: string): string {
    return `${this.config.serverUrl}/api/agent/jobs/${encodeURIComponent(job.id)}/${action}?attempt=${job.attempt}`;
  }

  async claim(): Promise<ClaimResult> {
    const res = await request(`${this.config.serverUrl}/api/agent/claim`, { method: 'POST', headers: this.headers() }, CALL_TIMEOUT_MS);
    if (res.status === 204) {
      await res.body?.cancel();
      return { kind: 'none' };
    }
    const body = await readJson(res);
    if (res.status === 200) return parseClaimedJob(body, this.config.serverUrl);
    const code = isRecord(body) && typeof body.error === 'string' ? ` ${body.error}` : '';
    if (res.status === 401) throw new ServerError(`server từ chối token (401), kiểm ${envKey(this.config.name, 'AGENT_TOKEN')}`);
    if (res.status === 503) throw new ServerError(`server chưa bật agent (503${code})`);
    throw new ServerError(`claim trả HTTP ${res.status}${code}`);
  }

  /** Downloads the job's input image through its signed URL (no token) and checks it is an image. */
  async downloadInput(job: AgentJob, signal?: AbortSignal): Promise<{ bytes: Uint8Array; contentType: string; ext: string }> {
    const res = await request(job.inputUrl, {}, TRANSFER_TIMEOUT_MS, signal);
    if (!res.ok) {
      await res.body?.cancel();
      throw new JobError(`input download failed (HTTP ${res.status})`);
    }
    const bytes = await readBytes(res, MAX_INPUT_BYTES);
    const type = sniffImageType(bytes);
    if (!type) throw new JobError('input is not a PNG, JPEG or WebP image');
    return { bytes, ...type };
  }

  /** Extends the lease; 409 means another claim owns the job now. */
  async heartbeat(job: AgentJob): Promise<void> {
    const res = await request(this.jobUrl(job, 'heartbeat'), { method: 'POST', headers: this.headers() }, CALL_TIMEOUT_MS);
    await res.body?.cancel();
    if (res.status === 409) throw new LeaseLostError();
    if (!res.ok) throw new ServerError(`heartbeat trả HTTP ${res.status}`);
  }

  async uploadResult(job: AgentJob, bytes: Uint8Array, contentType: string, signal?: AbortSignal): Promise<void> {
    const res = await request(
      this.jobUrl(job, 'result'),
      { method: 'POST', headers: this.headers({ 'Content-Type': contentType }), body: bytes },
      TRANSFER_TIMEOUT_MS,
      signal,
    );
    const body = await readJson(res);
    if (res.status === 409) throw new LeaseLostError();
    if (!res.ok) {
      const code = isRecord(body) && typeof body.error === 'string' ? `: ${body.error}` : '';
      throw new JobError(`server refused the result (HTTP ${res.status}${code})`);
    }
  }

  async fail(job: { id: string; attempt: number }, error: string): Promise<void> {
    const res = await request(
      this.jobUrl(job, 'fail'),
      {
        method: 'POST',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ error: error.slice(0, MAX_ERROR_LENGTH) }),
      },
      CALL_TIMEOUT_MS,
    );
    await res.body?.cancel();
    if (res.status === 409) throw new LeaseLostError();
    if (!res.ok) throw new ServerError(`fail trả HTTP ${res.status}`);
  }
}
