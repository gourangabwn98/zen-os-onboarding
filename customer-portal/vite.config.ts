import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/**
 * Customer Portal. A separate frontend using the SAME backend (/api) and database as the Admin Panel and Salesman Portal.
 * Production: built into customer-portal/dist and served by the backend at /customer.
 * Development: `npm run dev:customer` on port 5175, forwarding /api to the backend on port 4000.
 */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/customer/',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5175, strictPort: true, proxy: { '/api': 'http://localhost:4000' } },
  preview: { port: 5175 },
});
