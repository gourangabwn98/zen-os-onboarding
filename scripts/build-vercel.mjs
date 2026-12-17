/**
 * Builds the three frontends into one static site for Vercel:
 *   /          Admin Panel        (web/dist)
 *   /sales/    Salesman Portal    (salesman-portal/dist)
 *   /customer/ Customer Portal    (customer-portal/dist)
 * The API is not here: vercel.json forwards /api/* to the backend on Render.
 */
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
run('npm run build');
rmSync('vercel-dist', { recursive: true, force: true });
mkdirSync('vercel-dist', { recursive: true });
cpSync('web/dist', 'vercel-dist', { recursive: true });
cpSync('salesman-portal/dist', 'vercel-dist/sales', { recursive: true });
cpSync('customer-portal/dist', 'vercel-dist/customer', { recursive: true });
console.log('vercel-dist ready: /, /sales/, /customer/');
