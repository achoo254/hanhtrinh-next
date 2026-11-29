// Entry point of the PC agent (bundled to dist/hanhtrinh-agent.cjs, then to a single .exe for the tray).
import { Agent } from './agent';
import { loadConfig } from './config';
import { HEALTH_HOST, HEALTH_PORT, startHealthServer } from './health-server';
import { logError, logInfo } from './log';

async function main(): Promise<void> {
  const agent = new Agent({ loadConfig: () => loadConfig(process.env) });
  try {
    await startHealthServer(() => agent.status());
  } catch (err) {
    // Usually another copy already holds the port; the tray restarts this one after a pause.
    logError(`không mở được http://${HEALTH_HOST}:${HEALTH_PORT}/health: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  logInfo(`agent chạy, trạng thái ở http://${HEALTH_HOST}:${HEALTH_PORT}/health`);
  // A job cut short by a stop is not reported: its lease runs out and the server hands it out again.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      logInfo(`nhận ${signal}, dừng`);
      process.exit(0);
    });
  }
  await agent.run();
}

main().catch((err: unknown) => {
  logError(`agent dừng vì lỗi: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exit(1);
});
