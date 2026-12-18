import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * Admin Panel. API_URL comes from web/.env (see .env.example).
 * The browser always calls /api on its own address so the login cookie stays first-party;
 * the dev server forwards /api to API_URL. In production, vercel.json does the forwarding.
 */
export default defineConfig(({ mode }) => {
  const api = loadEnv(mode, root, '').API_URL || 'http://localhost:4000';
  return {
    root,
    plugins: [react()],
    build: { outDir: 'dist', emptyOutDir: true },
    server: { port: 5173, proxy: { '/api': { target: api, changeOrigin: true } } },
  };
});
