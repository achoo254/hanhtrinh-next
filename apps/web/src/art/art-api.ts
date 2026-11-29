/**
 * The AI pictures of the signed-in account (`/api/art`, docs/art-queue.md): who draws them (the owner's PC, the
 * person's own OpenAI or Gemini key, or nobody yet), the portrait, the quota and the jobs, the person's own uploaded
 * pictures, and how the timeline finds the picture of a job or a year.
 */
import { ApiError, call, jsonInit } from '../api';

export const ART_JOB_STATUSES = ['pending', 'working', 'done', 'failed'] as const;
export type ArtJobStatus = (typeof ART_JOB_STATUSES)[number];
export type ArtKind = 'image' | 'clip';
export const AI_PROVIDERS = ['openai', 'gemini'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
/** `pc` the owner's PC, `openai`/`gemini` the person's own key, `none` no way to draw yet (uploads still work). */
export type DrawingEngine = 'pc' | AiProvider | 'none';
const ENGINES: readonly DrawingEngine[] = ['pc', 'openai', 'gemini', 'none'];

export interface AiKeyInfo {
  readonly provider: AiProvider;
  readonly last4: string;
  readonly createdAt: string;
}

export interface ArtJob {
  readonly id: string;
  readonly kind: ArtKind;
  /** Why a failed job failed (`ai-key-rejected`, `ai-quota`, …); null otherwise. */
  readonly error: string | null;
  readonly positionId: string | null;
  readonly year: number | null;
  readonly status: ArtJobStatus;
  readonly createdAt: string;
  readonly fileUrl: string | null;
  readonly mediaType: string | null;
}

export interface ArtOverview {
  readonly engine: DrawingEngine;
  readonly aiKey: AiKeyInfo | null;
  readonly portrait: { readonly present: boolean; readonly keep: boolean; readonly uploadedAt: string | null };
  readonly hasReference: boolean;
  readonly quota: {
    readonly imagesThisMonth: number;
    readonly imageLimit: number;
    readonly clipsThisYear: number;
    readonly clipLimit: number;
  };
  readonly jobs: readonly ArtJob[];
}

export type ArtRequest = { readonly kind: 'image'; readonly positionId: string } | { readonly kind: ArtKind; readonly year: number };

/** Same limit as the server; checked first so a too-large photo is refused before it is uploaded. */
export const PORTRAIT_MAX_BYTES = 8 * 1024 * 1024;
export const PORTRAIT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

type Rec = Readonly<Record<string, unknown>>;

function malformed(what: string): never {
  throw new ApiError(0, 'malformed', { what });
}

function record(value: unknown, what: string): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return malformed(what);
  // Checked just above: a non-null, non-array object, read only through the typed reads below.
  return value as Rec;
}

const num = (o: Rec, key: string): number => (typeof o[key] === 'number' ? o[key] : malformed(key));
const strOrNull = (o: Rec, key: string): string | null => (typeof o[key] === 'string' ? o[key] : o[key] === null ? null : malformed(key));
const numOrNull = (o: Rec, key: string): number | null => (typeof o[key] === 'number' ? o[key] : o[key] === null ? null : malformed(key));

export function readJob(value: unknown): ArtJob {
  const o = record(value, 'job');
  const kind = o.kind === 'image' || o.kind === 'clip' ? o.kind : malformed('kind');
  const status = ART_JOB_STATUSES.find((s) => s === o.status) ?? malformed('status');
  const id = strOrNull(o, 'id') ?? malformed('id');
  const createdAt = strOrNull(o, 'createdAt') ?? malformed('createdAt');
  return {
    id,
    kind,
    positionId: strOrNull(o, 'positionId'),
    year: numOrNull(o, 'year'),
    status,
    createdAt,
    error: typeof o.error === 'string' ? o.error : null,
    fileUrl: strOrNull(o, 'fileUrl'),
    mediaType: strOrNull(o, 'mediaType'),
  };
}

function readAiKey(value: unknown): AiKeyInfo | null {
  if (value === null || value === undefined) return null;
  const o = record(value, 'aiKey');
  const provider = AI_PROVIDERS.find((p) => p === o.provider) ?? malformed('provider');
  return { provider, last4: strOrNull(o, 'last4') ?? malformed('last4'), createdAt: strOrNull(o, 'createdAt') ?? malformed('createdAt') };
}

export function readOverview(value: unknown): ArtOverview {
  const o = record(value, 'art');
  const portrait = record(o.portrait, 'portrait');
  const quota = record(o.quota, 'quota');
  return {
    // An older server without engines drew everything on the PC.
    engine: ENGINES.find((e) => e === o.engine) ?? 'pc',
    aiKey: readAiKey(o.aiKey),
    portrait: { present: portrait.present === true, keep: portrait.keep === true, uploadedAt: strOrNull(portrait, 'uploadedAt') },
    hasReference: o.hasReference === true,
    quota: { imagesThisMonth: num(quota, 'imagesThisMonth'), imageLimit: num(quota, 'imageLimit'), clipsThisYear: num(quota, 'clipsThisYear'), clipLimit: num(quota, 'clipLimit') },
    jobs: Array.isArray(o.jobs) ? o.jobs.map(readJob) : malformed('jobs'),
  };
}

export const getArt = async (): Promise<ArtOverview> => readOverview(await call('/api/art'));

export async function uploadPortrait(file: Blob): Promise<void> {
  await call('/api/art/portrait', { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
}

export async function setKeepPortrait(keep: boolean): Promise<void> {
  await call('/api/art/portrait', jsonInit('PATCH', { keep }));
}

export async function removePortrait(): Promise<void> {
  await call('/api/art/portrait', { method: 'DELETE' });
}

/** Checks the key with the service and stores it; the answer shows only its provider and last four characters. */
export async function saveAiKey(provider: AiProvider, key: string): Promise<void> {
  await call('/api/art/ai-key', jsonInit('PUT', { provider, key }));
}

export async function deleteAiKey(): Promise<void> {
  await call('/api/art/ai-key', { method: 'DELETE' });
}

/** The person's own picture for a job or a year, replacing the older one. */
export async function uploadPicture(subject: { readonly positionId: string } | { readonly year: number }, file: Blob): Promise<ArtJob> {
  const form = new FormData();
  if ('positionId' in subject) form.set('positionId', subject.positionId);
  else form.set('year', String(subject.year));
  form.set('file', file);
  return readJob(await call('/api/art/uploads', { method: 'POST', body: form }));
}

export async function requestArt(request: ArtRequest): Promise<ArtJob> {
  return readJob(await call('/api/art/jobs', jsonInit('POST', request)));
}

/** What the timeline shows for one subject: the finished file (newest), and the job still waiting or failed, if any. */
export interface SubjectArt {
  readonly done: ArtJob | null;
  /** The newest job that is not done, when it is newer than the finished one. */
  readonly open: ArtJob | null;
}

/** Jobs grouped by subject: `image:pos:<id>`, `image:year:<year>`, `clip:year:<year>`. */
export function subjectKey(kind: ArtKind, subject: { readonly positionId: string } | { readonly year: number }): string {
  return 'positionId' in subject ? `${kind}:pos:${subject.positionId}` : `${kind}:year:${subject.year}`;
}

export function artBySubject(jobs: readonly ArtJob[]): ReadonlyMap<string, SubjectArt> {
  const map = new Map<string, SubjectArt>();
  // Newest first, as the server lists them: the first done job and the first open job of a subject win.
  for (const job of [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const key = job.positionId !== null ? subjectKey(job.kind, { positionId: job.positionId }) : job.year !== null ? subjectKey(job.kind, { year: job.year }) : null;
    if (key === null) continue;
    const entry = map.get(key) ?? { done: null, open: null };
    if (job.status === 'done') {
      if (!entry.done) map.set(key, { ...entry, done: job });
    } else if (!entry.open && !entry.done) {
      map.set(key, { ...entry, open: job });
    }
  }
  return map;
}
