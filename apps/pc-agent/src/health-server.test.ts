import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { HealthStatus } from './agent';
import { startHealthServer } from './health-server';

describe('startHealthServer', () => {
  it('answers GET /health with the agent status as JSON and 404 elsewhere', async () => {
    const status: HealthStatus = {
      ok: true,
      configured: true,
      comfy: 'up',
      lastPollAt: '2026-11-29T00:00:00.000Z',
      job: { id: 'job-1', kind: 'image', startedAt: '2026-11-29T00:00:01.000Z' },
      lastError: null,
    };
    const server = await startHealthServer(() => status, 0);
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const res = await fetch(`${base}/health`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual(status);
      expect((await fetch(`${base}/other`)).status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
