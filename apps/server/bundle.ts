// Production bundle: one ESM file. Migrations are found through @hanhtrinh/db at run time, so the release keeps the
// workspace's node_modules (pnpm install --prod on the server).
import { build } from 'esbuild';

await build({
  // The server, the dev command that sends one reminder (src/remind.ts), and the export of the security news for its move into Chat (src/export-intel.ts).
  entryPoints: { server: 'src/server.ts', remind: 'src/remind.ts', 'export-intel': 'src/export-intel.ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  // PGlite is dev/test only and loaded on demand; pg-native is an optional driver pg never needs here.
  external: ['@electric-sql/pglite', 'drizzle-orm/pglite', 'drizzle-orm/pglite/migrator', 'pg-native'],
  // Inlined CommonJS packages (express, pg) still call require().
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  sourcemap: true,
  logLevel: 'info',
});
