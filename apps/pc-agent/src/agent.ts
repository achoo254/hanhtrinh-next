// The agent loop: check ComfyUI, claim one job, draw it, upload the result. One job at a time.
import { ComfyClient, type ComfyState, type UploadedImage, loadImageValue, outputFiles } from './comfy';
import { type CleanupDirs, cleanupInput, cleanupJobFiles, cleanupOutputs } from './comfy-cleanup';
import type { ConfigResult } from './config';
import { JobError, LeaseLostError, describeError } from './http';
import { logError, logInfo } from './log';
import { type AgentJob, type ClaimResult, MAX_RESULT_BYTES, ServerClient, ServerError, resultContentType } from './server-api';
import { buildWorkflow, isVideoWorkflow } from './workflows';

export interface AgentTimings {
  /** Pause between polls when there is no work. */
  pollIntervalMs: number;
  heartbeatMs: number;
  imageTimeoutMs: number;
  clipTimeoutMs: number;
  /** Pause between two /history reads. */
  comfyPollMs: number;
}

export const DEFAULT_TIMINGS: AgentTimings = {
  pollIntervalMs: 30_000,
  heartbeatMs: 5 * 60_000,
  imageTimeoutMs: 10 * 60_000,
  clipTimeoutMs: 30 * 60_000,
  comfyPollMs: 1000,
};

export interface HealthStatus {
  ok: true;
  configured: boolean;
  comfy: ComfyState;
  lastPollAt: string | null;
  job: { id: string; kind: AgentJob['kind']; startedAt: string } | null;
  lastError: string | null;
}

export interface AgentDeps {
  loadConfig: () => Promise<ConfigResult>;
  /** ComfyUI folders to delete a job's files from once it is uploaded, failed or lost; null turns cleanup off. */
  cleanupDirs: CleanupDirs | null;
  timings?: Partial<AgentTimings>;
}

/** What one loop iteration did; `worked` means poll again at once, there may be more jobs. */
export type TickOutcome = 'not-configured' | 'comfy-not-ready' | 'no-job' | 'worked' | 'claim-error';

/** Log text of an error: server answers are already worded for the log, anything else is described. */
function errorText(err: unknown): string {
  return err instanceof ServerError ? err.message : describeError(err);
}

export class Agent {
  private readonly timings: AgentTimings;
  private configured = false;
  private configProblem: string | null = null;
  private comfy: ComfyState = 'down';
  private comfyChecked = false;
  private lastPollAt: Date | null = null;
  private job: HealthStatus['job'] = null;
  private lastError: string | null = null;
  /** Last claim problem of each server, logged once until it changes or clears. */
  private readonly pollProblems = new Map<string, string>();
  /** Which server is asked first on the next tick: they take turns, so one busy queue never starves the other. */
  private nextServer = 0;

  constructor(private readonly deps: AgentDeps) {
    this.timings = { ...DEFAULT_TIMINGS, ...deps.timings };
  }

  status(): HealthStatus {
    return {
      ok: true,
      configured: this.configured,
      comfy: this.comfy,
      lastPollAt: this.lastPollAt?.toISOString() ?? null,
      job: this.job,
      lastError: this.lastError,
    };
  }

  /** Polls forever; a finished job is followed at once by the next poll. */
  async run(): Promise<never> {
    for (;;) {
      let outcome: TickOutcome;
      try {
        outcome = await this.tick();
      } catch (err) {
        // tick() handles its own failures; this guards the loop against a bug taking the agent down.
        this.recordError(`vòng lặp lỗi: ${describeError(err)}`);
        outcome = 'claim-error';
      }
      if (outcome !== 'worked') await new Promise((resolve) => setTimeout(resolve, this.timings.pollIntervalMs));
    }
  }

  async tick(): Promise<TickOutcome> {
    const loaded = await this.deps.loadConfig();
    if (!loaded.ok) {
      this.configured = false;
      if (this.configProblem !== loaded.reason) {
        this.configProblem = loaded.reason;
        this.recordError(`chưa cấu hình: ${loaded.reason}`);
      }
      return 'not-configured';
    }
    if (!this.configured) {
      const servers = loaded.config.servers.map((s) => `${s.name} ${s.serverUrl}`).join(', ');
      logInfo(`đã cấu hình: server ${servers}, ComfyUI ${loaded.config.comfyUrl}`);
    }
    this.configured = true;
    this.configProblem = null;
    const config = loaded.config;

    const comfy = new ComfyClient(config.comfyUrl, this.timings.comfyPollMs);
    this.setComfy(await comfy.readiness());
    if (this.comfy !== 'up') return 'comfy-not-ready';

    const servers = config.servers.map((target) => new ServerClient(target));
    const first = this.nextServer % servers.length;
    this.nextServer = first + 1;
    let polled = false;
    for (let i = 0; i < servers.length; i++) {
      const server = servers[(first + i) % servers.length];
      if (!server) continue;
      let claimed: ClaimResult;
      try {
        claimed = await server.claim();
      } catch (err) {
        const message = `${server.name}: ${err instanceof ServerError ? err.message : `claim lỗi: ${describeError(err)}`}`;
        if (this.pollProblems.get(server.name) !== message) {
          this.pollProblems.set(server.name, message);
          this.recordError(message);
        }
        continue;
      }
      polled = true;
      this.lastPollAt = new Date();
      if (this.pollProblems.delete(server.name)) logInfo(`${server.name}: kéo job lại được`);
      if (claimed.kind === 'none') continue;
      if (claimed.kind === 'invalid') {
        this.recordError(`${server.name}: job không hợp lệ: ${claimed.reason}`);
        if (claimed.ref) await this.reportFailure(server, claimed.ref, claimed.reason);
        return 'worked';
      }
      await this.runJob(server, comfy, claimed.job);
      return 'worked';
    }
    return polled ? 'no-job' : 'claim-error';
  }

  private async runJob(server: ServerClient, comfy: ComfyClient, job: AgentJob): Promise<void> {
    const startedAt = new Date();
    this.job = { id: job.id, kind: job.kind, startedAt: startedAt.toISOString() };
    logInfo(`${server.name}: nhận job ${job.id} lần ${job.attempt} (${job.kind}, ${job.workflow})`);

    const abort = new AbortController();
    let leaseLost = false;
    const heartbeat = setInterval(() => {
      server.heartbeat(job).catch((err: unknown) => {
        if (err instanceof LeaseLostError) {
          leaseLost = true;
          abort.abort(err);
          return;
        }
        // The lease lasts 15 minutes and beats every 5, so one missed beat is not yet fatal.
        logError(`heartbeat job ${job.id} lỗi: ${errorText(err)}`);
      });
    }, this.timings.heartbeatMs);

    let stage = 'download input';
    let promptId: string | null = null;
    // Where ComfyUI stored the portrait for this job, once it said so: a failed or lost job deletes it too.
    let uploaded: UploadedImage | null = null;
    try {
      const input = await server.downloadInput(job, abort.signal);
      stage = 'upload input to ComfyUI';
      uploaded = await comfy.upload(input.bytes, `${server.name}-${job.id}-${job.attempt}.${input.ext}`, input.contentType, abort.signal);
      const workflow = buildWorkflow(job.workflow, {
        prompt: job.prompt,
        negative: job.negative,
        seed: job.seed,
        width: job.width,
        height: job.height,
        frames: job.frames,
        ref: loadImageValue(uploaded),
      });
      const video = isVideoWorkflow(job.workflow);
      if (video) await comfy.free(); // drop image models first, like artgen
      stage = 'queue prompt';
      promptId = await comfy.queue(workflow, abort.signal);
      stage = 'run workflow';
      const entry = await comfy.waitFor(promptId, video ? this.timings.clipTimeoutMs : this.timings.imageTimeoutMs, abort.signal);
      stage = 'fetch output';
      const wanted = job.kind === 'clip' ? 'video/' : 'image/';
      const outputs = outputFiles(entry);
      const output = outputs.find((f) => resultContentType(f.filename)?.startsWith(wanted));
      if (!output) throw new JobError(`workflow finished without a ${job.kind === 'clip' ? 'video' : 'image'} output`);
      const contentType = resultContentType(output.filename) ?? 'application/octet-stream';
      const bytes = await comfy.download(output, MAX_RESULT_BYTES, abort.signal);
      stage = 'upload result';
      await server.uploadResult(job, bytes, contentType, abort.signal);
      const seconds = Math.round((Date.now() - startedAt.getTime()) / 1000);
      logInfo(`xong job ${job.id}: ${contentType}, ${bytes.byteLength} byte, ${seconds} giây`);
      this.lastError = null;
      if (this.deps.cleanupDirs) await cleanupJobFiles(this.deps.cleanupDirs, uploaded, outputs);
    } catch (err) {
      if (promptId) await comfy.cancel(promptId);
      const dirs = this.deps.cleanupDirs;
      if (leaseLost || err instanceof LeaseLostError) {
        this.recordError(`job ${job.id} đã trao cho lần claim khác (lease-lost), bỏ việc đang làm`);
        // The input name carries this claim's attempt, so the claim that took over never uses this file. Outputs are
        // left alone: the prompt may still be writing them.
        if (dirs && uploaded) await cleanupInput(dirs, uploaded);
        return;
      }
      const message = `${stage}: ${describeError(err)}`;
      const detail = err instanceof JobError && err.logDetail ? ` (${err.logDetail})` : '';
      this.recordError(`job ${job.id} hỏng: ${message}${detail}`);
      await this.reportFailure(server, job, message);
      if (dirs) {
        if (uploaded) await cleanupInput(dirs, uploaded);
        // Only what the prompt's own /history lists by now; a retry draws everything again.
        if (promptId) await cleanupOutputs(dirs, await comfy.historyOutputs(promptId));
      }
    } finally {
      clearInterval(heartbeat);
      this.job = null;
    }
  }

  private async reportFailure(server: ServerClient, ref: { id: string; attempt: number }, message: string): Promise<void> {
    try {
      await server.fail(ref, message);
    } catch (err) {
      if (err instanceof LeaseLostError) return; // the job already belongs to another claim
      logError(`không báo được lỗi job ${ref.id}: ${errorText(err)}`);
    }
  }

  private setComfy(state: ComfyState): void {
    if (!this.comfyChecked) logInfo(`ComfyUI: ${state}`);
    else if (state !== this.comfy) logInfo(`ComfyUI: ${this.comfy} → ${state}`);
    this.comfy = state;
    this.comfyChecked = true;
  }

  private recordError(message: string): void {
    this.lastError = message;
    logError(message);
  }
}
