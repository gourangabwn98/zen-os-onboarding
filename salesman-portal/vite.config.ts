import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/**
 * Salesman Portal. A separate frontend that talks to the SAME backend (/api) and database as the Admin Panel.
 * Production: built into salesman-portal/dist and served by the backend at /sales.
 * Development: `npm run dev:sales` on port 5174, forwarding /api to the backend on port 4000.
 */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/sales/',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5174, strictPort: true, proxy: { '/api': 'http://localhost:4000' } },
  preview: { port: 5174 },
});
