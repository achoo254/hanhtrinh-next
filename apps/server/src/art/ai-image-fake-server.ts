// Tests only: a stand-in for OpenAI's and Gemini's image APIs on 127.0.0.1, so no test ever calls the real services.
// What it answers depends on the key presented: GOOD draws, BAD is refused (401), BROKE is out of quota (429), PRUDE
// declines to draw (OpenAI's moderation 400, Gemini's completed answer without a picture), HUGE answers past the size
// limit, TEXT answers a "picture" that is not one, FLAKY fails with a 500, ODD gets a plain 400 (a request the service
// will not take), SLOW never answers, CUT starts a 200 answer and drops the connection midway.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AiImageApis } from '../config';

export const FAKE_KEYS = {
  good: 'sk-good-0123456789abcdefWXYZ',
  bad: 'sk-bad-0123456789abcdefghijk',
  broke: 'sk-broke-0123456789abcdefghi',
  prude: 'sk-prude-0123456789abcdefghi',
  huge: 'sk-huge-0123456789abcdefghij',
  text: 'sk-text-0123456789abcdefghij',
  flaky: 'sk-flaky-0123456789abcdefghi',
  odd: 'sk-odd-0123456789abcdefghijk',
  slow: 'sk-slow-0123456789abcdefghij',
  cut: 'sk-cut-0123456789abcdefghijk',
} as const;

export const FAKE_PICTURE = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);

export interface FakeCall {
  readonly path: string;
  readonly headers: IncomingMessage['headers'];
  readonly body: unknown;
}

export interface FakeImageServer {
  readonly apis: AiImageApis;
  readonly calls: FakeCall[];
  close(): Promise<void>;
}

function keyOf(req: IncomingMessage): string {
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  const google = req.headers['x-goog-api-key'];
  return bearer ?? (typeof google === 'string' ? google : '');
}

export async function startFakeImageServer(): Promise<FakeImageServer> {
  const calls: FakeCall[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const path = (req.url ?? '').split('?')[0] ?? '';
      const raw = Buffer.concat(chunks).toString('utf8');
      calls.push({ path, headers: req.headers, body: raw === '' ? null : (JSON.parse(raw) as unknown) });
      const key = keyOf(req);
      const gemini = path.startsWith('/gemini');
      const send = (status: number, body: unknown): void => {
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      };
      if (key === FAKE_KEYS.bad) {
        if (gemini) return send(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] } });
        return send(401, { error: { message: `Incorrect API key provided: ${key.slice(0, 5)}****${key.slice(-4)}`, code: 'invalid_api_key' } });
      }
      if (key === FAKE_KEYS.slow) return; // held open until the client gives up or the server closes
      if (key === FAKE_KEYS.cut) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '100000' });
        res.write('{"data":[{"b64_json":"');
        setTimeout(() => res.destroy(), 20);
        return;
      }
      if (key === FAKE_KEYS.flaky) return send(500, { error: { message: 'The server had an error', type: 'server_error' } });
      if (key === FAKE_KEYS.odd && !path.endsWith('/models')) return send(400, { error: { message: 'Invalid value for size.', type: 'invalid_request_error', code: 'invalid_value' } });
      if (key === FAKE_KEYS.broke) return send(429, { error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } });
      if (path.endsWith('/models')) return send(200, { data: [{ id: 'some-model' }], models: [] });
      const picture = (key === FAKE_KEYS.text ? Buffer.from('not a picture') : FAKE_PICTURE).toString('base64');
      if (key === FAKE_KEYS.huge) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(`{"data":[{"b64_json":"${'A'.repeat(33 * 1024 * 1024)}"}]}`);
        return;
      }
      if (path === '/openai/images/edits') {
        if (key === FAKE_KEYS.prude) return send(400, { error: { message: 'Your request was rejected by the safety system.', code: 'moderation_blocked' } });
        return send(200, { created: 0, data: [{ b64_json: picture }] });
      }
      if (path === '/gemini/interactions') {
        const content = key === FAKE_KEYS.prude ? [{ type: 'text', text: 'I cannot help with that.' }] : [{ type: 'text', text: 'Here it is' }, { type: 'image', mime_type: 'image/png', data: picture }];
        return send(200, { id: 'i1', status: 'completed', steps: [{ type: 'model_output', content }] });
      }
      return send(404, { error: { message: 'no such route' } });
    });
  });
  server.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  return {
    apis: { openai: `${base}/openai`, gemini: `${base}/gemini` },
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
