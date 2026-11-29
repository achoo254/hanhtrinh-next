/**
 * The two image services a person may draw with, using their own API key: a small adapter each, plain fetch, no SDK.
 * Both redraw the person from a reference image (portrait or character reference) with the same prompt as the PC.
 *
 *   OpenAI  POST {openai}/images/edits (JSON body, the reference as a base64 data URL), answer `data[0].b64_json`.
 *           https://developers.openai.com/api/reference/resources/images/methods/edit
 *   Gemini  POST {gemini}/interactions (Interactions API), answer `steps[].content[]` of type `image`.
 *           https://ai.google.dev/gemini-api/docs/image-generation, https://ai.google.dev/api/interactions-api
 *
 * A key is checked with the cheapest call each service has: listing models. Failures come out as AiProviderError with
 * a code the person can act on; its message holds only the provider, the code and the HTTP status, never the key and
 * never the service's own text (OpenAI's 401 text quotes part of the key).
 */
import type { AI_KEY_PROVIDERS } from '@hanhtrinh/db';
import type { AiImageApis } from '../config';
import { isImageType, sniffMediaType, type ImageType } from './art-files';
import { IMAGE_SIZE } from './art-prompts';

export type AiProvider = (typeof AI_KEY_PROVIDERS)[number];

/** Models, pinned so a change is a one-line edit (names as listed in the official references, 11/2026). */
export const OPENAI_IMAGE_MODEL = 'gpt-image-2.5-sunburst';
export const GEMINI_IMAGE_MODEL = 'gemini-nano-banana-2.1';
/** The Interactions API revision the request and answer shapes below follow. */
export const GEMINI_API_REVISION = '2026-05-20';
/** OpenAI takes the PC's 16:10 size as is; Gemini has no 16:10, 16:9 at 1K is the nearest. */
const OPENAI_SIZE = `${IMAGE_SIZE.width}x${IMAGE_SIZE.height}`;
const GEMINI_FORMAT = { type: 'image', mime_type: 'image/png', aspect_ratio: '16:9', image_size: '1K' } as const;

/** How long one drawing may take, and one key check. */
export const DRAW_TIMEOUT_MS = 180_000;
export const KEY_CHECK_TIMEOUT_MS = 15_000;
/** Largest answer read: a 1K picture in base64 is a few MB; anything far above is not what was asked. */
export const AI_RESPONSE_MAX_BYTES = 32 * 1024 * 1024;

/**
 * `ai-key-rejected` the service refused the key (401/403, or Gemini's invalid-key 400); `ai-quota` its rate or
 * billing limit (429); `ai-refused` it would not draw this (safety); `ai-bad-request` any other 4xx (400/404/422…: the
 * same request would be refused again); `ai-timeout` no full answer in time after the request went out;
 * `ai-bad-response` an answer cut off midway, too large, or without a usable picture; `ai-error` the request never got
 * an answer (connection refused, reset, DNS) or the service failed (5xx).
 *
 * Only `ai-error` is worth another try: with any other code the service may already have drawn, and charged the
 * person's account for, the picture, or would refuse it again.
 */
export const AI_FAILURE_CODES = ['ai-key-rejected', 'ai-quota', 'ai-refused', 'ai-bad-request', 'ai-timeout', 'ai-bad-response', 'ai-error'] as const;
export type AiFailureCode = (typeof AI_FAILURE_CODES)[number];

export const isRetryableAiFailure = (code: AiFailureCode): boolean => code === 'ai-error';

export class AiProviderError extends Error {
  constructor(
    readonly code: AiFailureCode,
    provider: AiProvider,
    status: number | null,
  ) {
    super(`${provider} ${code}${status === null ? '' : ` (HTTP ${status})`}`);
    this.name = 'AiProviderError';
  }
}

export interface ReferenceImage {
  readonly bytes: Buffer;
  readonly mediaType: ImageType;
}

/** A rejected fetch or body read caused by the request's own deadline (AbortSignal.timeout). */
const isTimeout = (error: unknown): boolean => error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

/**
 * Reads a body up to `max` bytes; past it the transfer is cancelled (`ai-bad-response`). A read that fails midway is
 * `ai-timeout` when the deadline cut it, `ai-bad-response` otherwise (connection lost after the answer started).
 */
async function readLimited(res: Response, max: number, provider: AiProvider): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > max) {
    await res.body?.cancel().catch(() => undefined);
    throw new AiProviderError('ai-bad-response', provider, res.status);
  }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        throw new AiProviderError('ai-bad-response', provider, res.status);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    throw new AiProviderError(isTimeout(error) ? 'ai-timeout' : 'ai-bad-response', provider, res.status);
  }
  return Buffer.concat(chunks);
}

function parseJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

const SAFETY_WORDS = /safety|moderation|content[ _]policy|prohibited|blocked/i;

/** The failure code of a non-2xx answer, read from its status and (never logged) error body. */
function failureOf(provider: AiProvider, status: number, body: unknown): AiFailureCode {
  if (status === 401 || status === 403) return 'ai-key-rejected';
  if (status === 429) return 'ai-quota';
  const error = isRecord(body) && isRecord(body.error) ? body.error : {};
  const detail = [textOf(error.code), textOf(error.type), textOf(error.status), textOf(error.message), JSON.stringify(error.details ?? '')].join(' ');
  if (provider === 'gemini' && status === 400 && /API_KEY_INVALID|API key not valid/i.test(detail)) return 'ai-key-rejected';
  if (status === 400 && SAFETY_WORDS.test(detail)) return 'ai-refused';
  if (status >= 500) return 'ai-error';
  return 'ai-bad-request';
}

async function send(provider: AiProvider, url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    // The cause names neither the key nor the body, but nothing of it is kept anyway. A timeout means the request went
    // out and the service may be drawing (and charging) it; any other failure means no answer ever came.
    throw new AiProviderError(isTimeout(error) ? 'ai-timeout' : 'ai-error', provider, null);
  }
  let bytes: Buffer;
  try {
    bytes = await readLimited(res, AI_RESPONSE_MAX_BYTES, provider);
  } catch (error) {
    // A refusal whose body was cut off is still the refusal its status says.
    if (!res.ok) throw new AiProviderError(failureOf(provider, res.status, null), provider, res.status);
    throw error;
  }
  const body = parseJson(bytes);
  if (!res.ok) throw new AiProviderError(failureOf(provider, res.status, body), provider, res.status);
  return body;
}

function headersFor(provider: AiProvider, key: string, json: boolean): Record<string, string> {
  const auth: Record<string, string> = provider === 'openai' ? { Authorization: `Bearer ${key}` } : { 'x-goog-api-key': key, 'Api-Revision': GEMINI_API_REVISION };
  return json ? { ...auth, 'Content-Type': 'application/json' } : auth;
}

/** Lists models with the key: resolves when the service accepts it, throws AiProviderError otherwise. */
export async function checkAiKey(apis: AiImageApis, provider: AiProvider, key: string): Promise<void> {
  const url = provider === 'openai' ? `${apis.openai}/models` : `${apis.gemini}/models?pageSize=1`;
  await send(provider, url, { method: 'GET', headers: headersFor(provider, key, false) }, KEY_CHECK_TIMEOUT_MS);
}

/** The picture in base64 `data`, if it is a PNG, JPEG or WebP (by its bytes). */
function pictureOf(data: unknown, provider: AiProvider): { bytes: Buffer; type: ImageType } {
  const bytes = typeof data === 'string' ? Buffer.from(data, 'base64') : Buffer.alloc(0);
  const type = sniffMediaType(bytes);
  if (!isImageType(type)) throw new AiProviderError('ai-bad-response', provider, null);
  return { bytes, type };
}

async function drawOpenAi(apis: AiImageApis, key: string, reference: ReferenceImage, prompt: string, timeoutMs: number): Promise<{ bytes: Buffer; type: ImageType }> {
  const body = {
    model: OPENAI_IMAGE_MODEL,
    prompt,
    images: [{ image_url: `data:${reference.mediaType};base64,${reference.bytes.toString('base64')}` }],
    size: OPENAI_SIZE,
    quality: 'medium',
    output_format: 'webp',
    n: 1,
  };
  const answer = await send('openai', `${apis.openai}/images/edits`, { method: 'POST', headers: headersFor('openai', key, true), body: JSON.stringify(body) }, timeoutMs);
  const first = isRecord(answer) && Array.isArray(answer.data) ? (answer.data as unknown[])[0] : undefined;
  return pictureOf(isRecord(first) ? first.b64_json : undefined, 'openai');
}

async function drawGemini(apis: AiImageApis, key: string, reference: ReferenceImage, prompt: string, timeoutMs: number): Promise<{ bytes: Buffer; type: ImageType }> {
  const body = {
    model: GEMINI_IMAGE_MODEL,
    input: [
      { type: 'text', text: prompt },
      { type: 'image', mime_type: reference.mediaType, data: reference.bytes.toString('base64') },
    ],
    response_format: GEMINI_FORMAT,
    // Nothing of the portrait is kept for later retrieval.
    store: false,
  };
  const answer = await send('gemini', `${apis.gemini}/interactions`, { method: 'POST', headers: headersFor('gemini', key, true), body: JSON.stringify(body) }, timeoutMs);
  if (!isRecord(answer) || answer.status !== 'completed' || !Array.isArray(answer.steps)) throw new AiProviderError('ai-bad-response', 'gemini', null);
  const images = (answer.steps as unknown[])
    .flatMap((step) => (isRecord(step) && Array.isArray(step.content) ? (step.content as unknown[]) : []))
    .filter((part): part is Readonly<Record<string, unknown>> => isRecord(part) && part.type === 'image');
  const last = images.at(-1);
  // A completed answer with no picture is the model declining (it answers in text instead).
  if (!last) throw new AiProviderError('ai-refused', 'gemini', null);
  return pictureOf(last.data, 'gemini');
}

/** Redraws the reference with `prompt` on the person's own account at `provider`, waiting up to `timeoutMs`. */
export function drawWithAiKey(
  apis: AiImageApis,
  provider: AiProvider,
  key: string,
  reference: ReferenceImage,
  prompt: string,
  timeoutMs: number = DRAW_TIMEOUT_MS,
): Promise<{ bytes: Buffer; type: ImageType }> {
  return provider === 'openai' ? drawOpenAi(apis, key, reference, prompt, timeoutMs) : drawGemini(apis, key, reference, prompt, timeoutMs);
}
