import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * Customer Portal. A separate frontend using the SAME backend (/api) and database as the Admin Panel and Salesman Portal.
 * Production: built into customer-portal/dist and served at /customer (vercel.json forwards /api to the backend).
 * Development: `npm run dev:customer` on port 5175, forwarding /api to API_URL from customer-portal/.env.
 * The browser always calls /api on its own address so the login cookie stays first-party.
 */
export default defineConfig(({ mode }) => {
  const api = loadEnv(mode, root, '').API_URL || 'http://localhost:4000';
  return {
    root,
    base: '/customer/',
    plugins: [react()],
    build: {
      outDir: 'dist', emptyOutDir: true,
      // React and the router change rarely: a separate chunk stays in the browser cache across app updates.
      rollupOptions: { output: { manualChunks: (id: string) => (/node_modules[\/](react|react-dom|react-router|react-router-dom|scheduler)[\/]/.test(id) ? 'vendor' : undefined) } },
    },
    server: { port: 5175, strictPort: true, proxy: { '/api': { target: api, changeOrigin: true } } },
    preview: { port: 5175 },
  };
});
