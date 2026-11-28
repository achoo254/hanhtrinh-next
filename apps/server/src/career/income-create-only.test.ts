/**
 * Adding an income year (`PUT /api/income-years/:year?create=1`) never merges into a year already recorded: it answers
 * 409 `year-exists` and leaves the stored amounts alone. Only the caller's own years count: another account having
 * the same year does not block it. Without the flag the PUT stays an upsert.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiRequest, startTestApp, type TestApp } from '../test-support';

let app: TestApp;
let alice: string;
let bob: string;

beforeAll(async () => {
  app = await startTestApp();
  alice = (await app.signIn('alice')).cookie;
  bob = (await app.signIn('bob')).cookie;
});
afterAll(async () => {
  await app.close();
});

describe('adding an income year', () => {
  it('creates a new year, then refuses to add it again and keeps the stored amounts', async () => {
    const made = await apiRequest(app, alice, 'PUT', '/api/income-years/2022?create=1', { netActual: 300_000_000, estimated: true });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ year: 2022, netActual: 300_000_000, estimated: true });

    const again = await apiRequest(app, alice, 'PUT', '/api/income-years/2022?create=1', { netActual: 1, grossActual: 2 });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: 'year-exists' });
    expect((await apiRequest(app, alice, 'GET', '/api/income-years/2022')).body).toMatchObject({ netActual: 300_000_000, grossActual: null, estimated: true });
  });

  it("is not blocked by another account's row of the same year, and does not touch it", async () => {
    expect((await apiRequest(app, alice, 'PUT', '/api/income-years/2023', { netActual: 500_000_000 })).status).toBe(200);
    const bobs = await apiRequest(app, bob, 'PUT', '/api/income-years/2023?create=1', { netActual: 7 });
    expect(bobs.status).toBe(200);
    expect(bobs.body).toMatchObject({ year: 2023, netActual: 7 });
    expect((await apiRequest(app, alice, 'GET', '/api/income-years/2023')).body).toMatchObject({ netActual: 500_000_000 });
  });

  it('still upserts without the flag', async () => {
    expect((await apiRequest(app, alice, 'PUT', '/api/income-years/2022', { grossActual: 400_000_000 })).body).toMatchObject({
      netActual: 300_000_000,
      grossActual: 400_000_000,
    });
  });
});
