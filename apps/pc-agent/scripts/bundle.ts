// One CommonJS file with every module and both workflows inlined (Node built-ins only), ready for a Node SEA.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'dist/hanhtrinh-agent.cjs',
  logLevel: 'info',
});
