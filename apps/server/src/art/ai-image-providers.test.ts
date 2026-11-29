/** The OpenAI and Gemini adapters against the fake services: request shape, the picture read back, failure codes. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FAKE_KEYS, FAKE_PICTURE, startFakeImageServer, type FakeImageServer } from './ai-image-fake-server';
import { AiProviderError, checkAiKey, drawWithAiKey, GEMINI_IMAGE_MODEL, OPENAI_IMAGE_MODEL, type AiFailureCode, type AiProvider } from './ai-image-providers';

let fake: FakeImageServer;
const reference = { bytes: Buffer.from(FAKE_PICTURE), mediaType: 'image/png' as const };

beforeAll(async () => {
  fake = await startFakeImageServer();
});
afterAll(async () => {
  await fake.close();
});

async function failure(run: () => Promise<unknown>): Promise<{ code: AiFailureCode; message: string }> {
  try {
    await run();
  } catch (error) {
    if (error instanceof AiProviderError) return { code: error.code, message: error.message };
    throw error;
  }
  throw new Error('expected a failure');
}

describe('drawing', () => {
  it('asks OpenAI to edit the reference with the pinned model and the PC size', async () => {
    const picture = await drawWithAiKey(fake.apis, 'openai', FAKE_KEYS.good, reference, 'a prompt');
    expect(picture.type).toBe('image/png');
    expect(Buffer.compare(picture.bytes, FAKE_PICTURE)).toBe(0);
    const call = fake.calls.at(-1);
    expect(call?.path).toBe('/openai/images/edits');
    expect(call?.headers.authorization).toBe(`Bearer ${FAKE_KEYS.good}`);
    expect(call?.body).toMatchObject({ model: OPENAI_IMAGE_MODEL, prompt: 'a prompt', size: '1024x640', images: [{ image_url: `data:image/png;base64,${FAKE_PICTURE.toString('base64')}` }] });
  });

  it('asks Gemini through the Interactions API, nothing stored, and takes the picture of the answer', async () => {
    const picture = await drawWithAiKey(fake.apis, 'gemini', FAKE_KEYS.good, reference, 'a prompt');
    expect(Buffer.compare(picture.bytes, FAKE_PICTURE)).toBe(0);
    const call = fake.calls.at(-1);
    expect(call?.path).toBe('/gemini/interactions');
    expect(call?.headers['x-goog-api-key']).toBe(FAKE_KEYS.good);
    expect(call?.body).toMatchObject({ model: GEMINI_IMAGE_MODEL, store: false, input: [{ type: 'text', text: 'a prompt' }, { type: 'image', mime_type: 'image/png' }] });
  });

  it.each<[AiProvider, string, AiFailureCode]>([
    ['openai', FAKE_KEYS.bad, 'ai-key-rejected'],
    ['gemini', FAKE_KEYS.bad, 'ai-key-rejected'],
    ['openai', FAKE_KEYS.broke, 'ai-quota'],
    ['gemini', FAKE_KEYS.broke, 'ai-quota'],
    ['openai', FAKE_KEYS.prude, 'ai-refused'],
    ['gemini', FAKE_KEYS.prude, 'ai-refused'],
    ['openai', FAKE_KEYS.huge, 'ai-error'],
    ['openai', FAKE_KEYS.text, 'ai-error'],
  ])('%s with %s fails as %s, naming neither the key nor the service text', async (provider, key, code) => {
    const result = await failure(() => drawWithAiKey(fake.apis, provider, key, reference, 'p'));
    expect(result.code).toBe(code);
    expect(result.message).not.toContain(key);
    expect(result.message).not.toContain(key.slice(-4));
    expect(result.message).not.toMatch(/Incorrect|exceeded|safety system/i);
  });

  it('fails as ai-error when the service cannot be reached', async () => {
    const down = { openai: 'http://127.0.0.1:9/v1', gemini: 'http://127.0.0.1:9/v1beta' };
    expect((await failure(() => drawWithAiKey(down, 'openai', FAKE_KEYS.good, reference, 'p'))).code).toBe('ai-error');
  });
});

describe('checking a key', () => {
  it('lists models with it', async () => {
    await expect(checkAiKey(fake.apis, 'openai', FAKE_KEYS.good)).resolves.toBeUndefined();
    expect(fake.calls.at(-1)?.path).toBe('/openai/models');
    await expect(checkAiKey(fake.apis, 'gemini', FAKE_KEYS.good)).resolves.toBeUndefined();
    expect(fake.calls.at(-1)?.path).toBe('/gemini/models');
    expect((await failure(() => checkAiKey(fake.apis, 'gemini', FAKE_KEYS.bad))).code).toBe('ai-key-rejected');
  });
});
