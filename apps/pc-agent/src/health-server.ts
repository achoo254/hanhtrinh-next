// Local status endpoint for the tray: GET /health on 127.0.0.1 only.
import { type Server, createServer } from 'node:http';
import type { HealthStatus } from './agent';

export const HEALTH_HOST = '127.0.0.1';
export const HEALTH_PORT = 8190;

/** Starts listening; resolves once bound, rejects when the port cannot be taken. */
export function startHealthServer(status: () => HealthStatus, port = HEALTH_PORT): Promise<Server> {
  const server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && path === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(status()));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end('{"error":"not-found"}');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HEALTH_HOST, () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}
