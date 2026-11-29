import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { appBrand, REPO_ROOT_PATH } from './vite-brand.ts';

// The API server listens on 127.0.0.1:5336 in dev; the web dev server proxies to it so cookies stay same-origin.
const API = 'http://127.0.0.1:5336';
/** The MCP endpoint's Protected Resource Metadata (docs/mcp.md) is the server's too. */
const PROXY = { '/api': API, '/auth': API, '/mcp': API, '/.well-known/oauth-protected-resource': API, '/healthz': API };

export default defineConfig({
  plugins: [react(), ...appBrand()],
  server: {
    host: '127.0.0.1',
    fs: { allow: [REPO_ROOT_PATH] },
    proxy: PROXY,
  },
  preview: { host: '127.0.0.1', proxy: PROXY },
  build: { target: 'es2022', sourcemap: true },
});
