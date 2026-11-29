/**
 * A person's own API key for OpenAI or Gemini, and which engine draws their pictures. The key is sealed with
 * SecretCipher (MONEY_KEYS, a subkey per account, bound to art_ai_keys.key_sealed), checked with the service before it
 * is stored, and never leaves the server again: only its provider, last four characters and date are shown. Only the
 * AI worker opens it, for the account it belongs to.
 */
import type { SecretCipher } from '@hanhtrinh/crypto';
import { artAiKeys, type Db } from '@hanhtrinh/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { HttpError } from '../http-error';
import { AiProviderError, checkAiKey, type AiProvider } from './ai-image-providers';
import type { ArtContext } from './art-store';

const KEY_FIELD = { table: 'art_ai_keys', column: 'key_sealed' } as const;

/** A key as typed: printable ASCII without spaces (both services' keys are), 20–256 characters. */
export const AiKeyInput = z.strictObject({
  provider: z.enum(['openai', 'gemini']),
  key: z
    .string()
    .trim()
    .min(20)
    .max(256)
    .regex(/^[\x21-\x7e]+$/),
});
export type AiKeyInput = z.infer<typeof AiKeyInput>;

export interface AiKeyInfo {
  readonly provider: AiProvider;
  readonly last4: string;
  readonly createdAt: Date;
}

/** `pc` for the accounts of ART_PC_ACCOUNT_IDS, the provider of their key for the others, `none` without one. */
export type DrawingEngine = 'pc' | AiProvider | 'none';

const asProvider = (value: string): AiProvider => (value === 'gemini' ? 'gemini' : 'openai');

export async function aiKeyInfo(db: Db, accountId: string): Promise<AiKeyInfo | null> {
  const [row] = await db.select({ provider: artAiKeys.provider, last4: artAiKeys.last4, createdAt: artAiKeys.createdAt }).from(artAiKeys).where(eq(artAiKeys.accountId, accountId));
  return row ? { provider: asProvider(row.provider), last4: row.last4, createdAt: row.createdAt } : null;
}

export async function drawingEngine(ctx: ArtContext): Promise<{ engine: DrawingEngine; key: AiKeyInfo | null }> {
  const key = await aiKeyInfo(ctx.db, ctx.accountId);
  if (ctx.pcAccounts.has(ctx.accountId)) return { engine: 'pc', key };
  return { engine: key?.provider ?? 'none', key };
}

/**
 * Checks the key with the service (listing models), then stores it sealed, replacing any earlier one. A refused key
 * is 422 `ai-key-invalid`; a service that cannot be reached is 502 `ai-key-check-failed` (nothing stored either way).
 */
export async function saveAiKey(ctx: ArtContext, input: AiKeyInput, now: Date): Promise<AiKeyInfo> {
  try {
    await checkAiKey(ctx.aiApis, input.provider, input.key);
  } catch (error) {
    if (!(error instanceof AiProviderError)) throw error;
    if (error.code === 'ai-key-rejected') throw new HttpError(422, 'ai-key-invalid', { provider: input.provider });
    if (error.code === 'ai-quota') throw new HttpError(422, 'ai-key-quota', { provider: input.provider });
    throw new HttpError(502, 'ai-key-check-failed', { provider: input.provider });
  }
  const keySealed = ctx.secrets.encrypt(ctx.accountId, KEY_FIELD, input.key);
  const info = { provider: input.provider, last4: input.key.slice(-4), createdAt: now };
  await ctx.db
    .insert(artAiKeys)
    .values({ accountId: ctx.accountId, keySealed, ...info })
    .onConflictDoUpdate({ target: artAiKeys.accountId, set: { keySealed, ...info } });
  return info;
}

/** Deletes the key; true when there was one. Jobs already waiting for it fail as `ai-key-missing`. */
export async function deleteAiKey(ctx: ArtContext): Promise<boolean> {
  const rows = await ctx.db.delete(artAiKeys).where(eq(artAiKeys.accountId, ctx.accountId)).returning({ accountId: artAiKeys.accountId });
  return rows.length > 0;
}

/** The key in clear, for the AI worker drawing a job of `accountId`; null when there is none (or it cannot be read). */
export async function openAiKey(db: Db, secrets: SecretCipher, accountId: string): Promise<{ provider: AiProvider; key: string } | null> {
  const [row] = await db.select({ provider: artAiKeys.provider, keySealed: artAiKeys.keySealed }).from(artAiKeys).where(eq(artAiKeys.accountId, accountId));
  if (!row) return null;
  try {
    return { provider: asProvider(row.provider), key: secrets.decrypt(accountId, KEY_FIELD, row.keySealed) };
  } catch {
    // Wrong keyring or a tampered row: the job fails as if there were no key; the log names neither.
    console.warn('ai key unreadable for an account');
    return null;
  }
}
