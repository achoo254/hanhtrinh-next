// ComfyUI HTTP client: readiness, input upload, queueing a workflow, waiting on /history and fetching the output.
// Mirrors tools/artgen/artgen.py (health, upload, generate, output_files).
import { JobError, isRecord, readBytes, readJson, request } from './http';
import type { WorkflowGraph } from './workflows';

export type ComfyState = 'up' | 'down' | 'busy' | 'no-gpu';

export interface OutputFile {
  filename: string;
  subfolder: string;
  type: string;
}

/** Where ComfyUI stored an uploaded input image (it may rename it on a clash). */
export interface UploadedImage {
  name: string;
  /** Subfolder of ComfyUI's input folder, '' for the folder itself. */
  subfolder: string;
}

/** The value a LoadImage node takes for an uploaded image. */
export function loadImageValue(image: UploadedImage): string {
  return image.subfolder !== '' ? `${image.subfolder}/${image.name}` : image.name;
}

const SMALL_TIMEOUT_MS = 10_000;
const UPLOAD_TIMEOUT_MS = 60_000;
const VIEW_TIMEOUT_MS = 600_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Every saved output of a finished prompt, whatever key the save node used (images, gifs, videos, audio). */
export function outputFiles(entry: unknown): OutputFile[] {
  if (!isRecord(entry) || !isRecord(entry.outputs)) return [];
  const files: OutputFile[] = [];
  for (const out of Object.values(entry.outputs)) {
    if (!isRecord(out)) continue;
    for (const items of Object.values(out)) {
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (isRecord(item) && typeof item.filename === 'string' && item.filename !== '' && item.type === 'output') {
          files.push({ filename: item.filename, subfolder: typeof item.subfolder === 'string' ? item.subfolder : '', type: 'output' });
        }
      }
    }
  }
  return files;
}

/** First node error of a /prompt answer as a short line: node, class and error type, never the input values. */
function describeNodeErrors(nodeErrors: Record<string, unknown>): string | null {
  const first = Object.entries(nodeErrors)[0];
  if (!first) return null;
  const [nodeId, detail] = first;
  const classType = isRecord(detail) && typeof detail.class_type === 'string' ? detail.class_type : 'unknown';
  const errors = isRecord(detail) && Array.isArray(detail.errors) ? detail.errors : [];
  const reasons = errors
    .filter(isRecord)
    .map((e) => {
      const input = isRecord(e.extra_info) && typeof e.extra_info.input_name === 'string' ? ` [${e.extra_info.input_name}]` : '';
      return `${typeof e.message === 'string' ? e.message : typeof e.type === 'string' ? e.type : 'error'}${input}`;
    })
    .join('; ');
  return `ComfyUI rejected node ${nodeId} (${classType}): ${reasons || 'invalid'}`.slice(0, 300);
}

/**
 * ComfyUI's execution error: node type and exception type for the server, the exception message only for the local
 * log (it may quote paths or values of the job).
 */
function executionError(status: Record<string, unknown>): JobError {
  const messages = Array.isArray(status.messages) ? status.messages : [];
  for (const message of messages) {
    if (!Array.isArray(message) || message[0] !== 'execution_error' || !isRecord(message[1])) continue;
    const info = message[1];
    const nodeType = typeof info.node_type === 'string' ? info.node_type : 'unknown';
    const exceptionType = typeof info.exception_type === 'string' ? info.exception_type : 'Exception';
    const text = typeof info.exception_message === 'string' ? info.exception_message.trim().slice(0, 500) : '';
    return new JobError(`ComfyUI error in ${nodeType}: ${exceptionType}`.slice(0, 300), text);
  }
  return new JobError('ComfyUI error');
}

export class ComfyClient {
  constructor(
    private readonly base: string,
    private readonly pollMs = 1000,
  ) {}

  /** `up` only when ComfyUI answers, lists a CUDA device and has nothing running or queued. */
  async readiness(): Promise<ComfyState> {
    try {
      const statsRes = await request(`${this.base}/system_stats`, {}, SMALL_TIMEOUT_MS);
      const stats = await readJson(statsRes);
      if (!statsRes.ok || !isRecord(stats)) return 'down';
      const devices = Array.isArray(stats.devices) ? stats.devices : [];
      if (!devices.some((d) => isRecord(d) && d.type === 'cuda')) return 'no-gpu';
      const queueRes = await request(`${this.base}/queue`, {}, SMALL_TIMEOUT_MS);
      const queue = await readJson(queueRes);
      if (!queueRes.ok || !isRecord(queue)) return 'down';
      const running = Array.isArray(queue.queue_running) ? queue.queue_running.length : 1;
      const pending = Array.isArray(queue.queue_pending) ? queue.queue_pending.length : 1;
      return running === 0 && pending === 0 ? 'up' : 'busy';
    } catch {
      return 'down';
    }
  }

  /** Uploads the input image; returns where ComfyUI stored it (see loadImageValue for the workflow value). */
  async upload(bytes: Uint8Array, filename: string, contentType: string, signal?: AbortSignal): Promise<UploadedImage> {
    const form = new FormData();
    form.append('image', new Blob([bytes], { type: contentType }), filename);
    form.append('overwrite', 'true');
    const res = await request(`${this.base}/upload/image`, { method: 'POST', body: form }, UPLOAD_TIMEOUT_MS, signal);
    const body = await readJson(res);
    if (!res.ok || !isRecord(body) || typeof body.name !== 'string' || body.name === '') {
      throw new JobError(`ComfyUI upload failed (HTTP ${res.status})`);
    }
    return { name: body.name, subfolder: typeof body.subfolder === 'string' ? body.subfolder : '' };
  }

  /** Queues the workflow and returns its prompt id; node errors fail the job like artgen does. */
  async queue(workflow: WorkflowGraph, signal?: AbortSignal): Promise<string> {
    const res = await request(
      `${this.base}/prompt`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow, client_id: crypto.randomUUID() }),
      },
      SMALL_TIMEOUT_MS,
      signal,
    );
    const body = await readJson(res);
    const promptId = isRecord(body) && typeof body.prompt_id === 'string' ? body.prompt_id : null;
    // ComfyUI runs the outputs that validate and silently drops the rest, so a broken node otherwise looks like a
    // job that "finished without an output file".
    const nodeErrors = isRecord(body) && isRecord(body.node_errors) ? describeNodeErrors(body.node_errors) : null;
    if (nodeErrors) {
      if (promptId) await this.cancel(promptId);
      throw new JobError(nodeErrors);
    }
    if (!res.ok || !promptId) {
      const type = isRecord(body) && isRecord(body.error) && typeof body.error.type === 'string' ? `: ${body.error.type}` : '';
      throw new JobError(`ComfyUI refused the prompt (HTTP ${res.status}${type})`);
    }
    return promptId;
  }

  /** Polls /history until the prompt completes, errors or runs past `timeoutMs`; returns its history entry. */
  async waitFor(promptId: string, timeoutMs: number, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (Date.now() > deadline) throw new JobError(`ComfyUI timed out after ${Math.round(timeoutMs / 1000)} s`);
      const res = await request(`${this.base}/history/${encodeURIComponent(promptId)}`, {}, SMALL_TIMEOUT_MS, signal);
      const body = await readJson(res);
      const entry = isRecord(body) ? body[promptId] : undefined;
      if (isRecord(entry) && isRecord(entry.status)) {
        if (entry.status.status_str === 'error') throw executionError(entry.status);
        if (entry.status.completed === true) return entry;
      }
      await sleep(this.pollMs, signal);
    }
  }

  /** The outputs the prompt's /history entry lists so far; [] when it has none or ComfyUI cannot say. Never throws. */
  async historyOutputs(promptId: string): Promise<OutputFile[]> {
    try {
      const res = await request(`${this.base}/history/${encodeURIComponent(promptId)}`, {}, SMALL_TIMEOUT_MS);
      const body = await readJson(res);
      return res.ok && isRecord(body) ? outputFiles(body[promptId]) : [];
    } catch {
      return [];
    }
  }

  async download(file: OutputFile, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
    const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder, type: file.type });
    const res = await request(`${this.base}/view?${query.toString()}`, {}, VIEW_TIMEOUT_MS, signal);
    if (!res.ok) {
      await res.body?.cancel();
      throw new JobError(`ComfyUI /view failed (HTTP ${res.status})`);
    }
    return readBytes(res, maxBytes);
  }

  /** Drops the prompt: removed from the queue if waiting, interrupted if running. Best effort, never throws. */
  async cancel(promptId: string): Promise<void> {
    try {
      const queue = await readJson(await request(`${this.base}/queue`, {}, SMALL_TIMEOUT_MS));
      if (!isRecord(queue)) return;
      const has = (list: unknown): boolean => Array.isArray(list) && list.some((e) => Array.isArray(e) && e[1] === promptId);
      if (has(queue.queue_running)) {
        // The prompt id limits the interrupt to our prompt on ComfyUI builds that support it.
        await this.post('/interrupt', { prompt_id: promptId });
      } else if (has(queue.queue_pending)) {
        await this.post('/queue', { delete: [promptId] });
      }
    } catch {
      // ComfyUI gone: nothing left to cancel.
    }
  }

  /** Unloads models to free VRAM (a 14B video model needs nearly all of it). Best effort, never throws. */
  async free(): Promise<void> {
    try {
      await this.post('/free', { unload_models: true, free_memory: true });
    } catch {
      // A ComfyUI that cannot free memory may still run the job; the job reports its own error if not.
    }
  }

  private async post(path: string, body: unknown): Promise<void> {
    const res = await request(
      `${this.base}${path}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      SMALL_TIMEOUT_MS,
    );
    await res.body?.cancel();
  }
}
