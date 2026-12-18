import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * Salesman Portal. A separate frontend that talks to the SAME backend (/api) and database as the Admin Panel.
 * Production: built into salesman-portal/dist and served at /sales (vercel.json forwards /api to the backend).
 * Development: `npm run dev:sales` on port 5174, forwarding /api to API_URL from salesman-portal/.env.
 * The browser always calls /api on its own address so the login cookie stays first-party.
 */
export default defineConfig(({ mode }) => {
  const api = loadEnv(mode, root, '').API_URL || 'http://localhost:4000';
  return {
    root,
    base: '/sales/',
    plugins: [react()],
    build: { outDir: 'dist', emptyOutDir: true },
    server: { port: 5174, strictPort: true, proxy: { '/api': { target: api, changeOrigin: true } } },
    preview: { port: 5174 },
  };
});
