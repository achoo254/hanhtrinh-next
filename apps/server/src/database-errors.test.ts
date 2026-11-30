import { DrizzleQueryError } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { errorForLog } from './database-errors';
import { apiRequest, startTestApp, type TestApp } from './test-support';

let app: TestApp;
beforeAll(async () => {
  app = await startTestApp();
});
afterAll(() => app.close());

it('a failed write never logs what the person wrote', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { cookie } = await app.signIn('logs');
  // Postgres refuses a NUL in text, which the schemas let through.
  const res = await apiRequest(app, cookie, 'POST', '/api/journal', { happenedOn: '2025-01-01', content: 'My private words', tags: ['my\u0000tag'] });
  expect(res.status).toBe(500);
  const logged = JSON.stringify(errors.mock.calls);
  expect(logged).toContain('database error');
  for (const text of ['private words', 'tag', 'insert into']) expect(logged).not.toContain(text);
  errors.mockRestore();
});

it('errorForLog keeps the code of a failed connection and the message of any other error', () => {
  const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
  expect(errorForLog(new DrizzleQueryError('insert into t values ($1)', ['secret'], refused))).toBe('database error ECONNREFUSED');
  expect(errorForLog(new DrizzleQueryError('select 1', ['secret'], new Error('secret')))).toBe('database error unknown');
  expect(errorForLog(new Error('plain bug'))).toBe('plain bug');
});
