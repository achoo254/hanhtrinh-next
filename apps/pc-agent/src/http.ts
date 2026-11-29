// Small fetch helpers shared by the ComfyUI and server clients.

/** A job failure whose message is safe to send to the server: no prompt, no user data, no token. */
export class JobError extends Error {
  override name = 'JobError';
  /** Extra detail for the local log only, never sent to the server. */
  readonly logDetail: string;
  constructor(message: string, logDetail = '') {
    super(message);
    this.logDetail = logDetail;
  }
}

/** The server gave the job to another claim (409 lease-lost): drop the work, report nothing. */
export class LeaseLostError extends Error {
  override name = 'LeaseLostError';
  constructor() {
    super('lease-lost');
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** fetch with a per-request timeout, also cancelled by `signal` (the job's abort). */
export async function request(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  return fetch(url, { ...init, signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
}

/** JSON body, or `null` when the body is empty or not JSON. */
export async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Reads the whole body, refusing anything over `maxBytes` before and while it streams. */
export async function readBytes(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new JobError(`file larger than ${maxBytes} bytes`);
  }
  if (!res.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new JobError(`file larger than ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** A short, data-free description of an error for logs and for `/fail`. */
export function describeError(err: unknown): string {
  if (err instanceof JobError) return err.message;
  if (err instanceof Error) {
    if (err.name === 'TimeoutError') return 'request timed out';
    if (err.name === 'AbortError') return 'aborted';
    // fetch() rejects with "fetch failed" and the reason (ECONNREFUSED, ENOTFOUND, …) in `cause`.
    const cause = err.cause;
    if (isRecord(cause) && typeof cause.code === 'string') return `network error (${cause.code})`;
    if (err.message === 'fetch failed') return 'network error';
    return `unexpected error (${err.name})`;
  }
  return 'unexpected error';
}
