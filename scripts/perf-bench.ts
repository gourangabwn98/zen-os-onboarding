/**
 * Measures API response time (median of RUNS) and bytes on the wire against a RUNNING server that uses the
 * perf dataset from scripts/perf-seed.ts. Read-only: it only signs in and calls GET endpoints.
 *
 *   BENCH_URL=http://localhost:4200 BENCH_OUT=var/perf-before.json npx tsx scripts/perf-bench.ts
 *   BENCH_COMPARE=var/perf-before.json ...   prints a before/after table
 */
import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const BASE = new URL(process.env.BENCH_URL || 'http://localhost:4200');
const RUNS = Number(process.env.BENCH_RUNS || 7);
const PW = 'Perf-pass-2026';

function req(method: string, path: string, cookie = '', body?: unknown): Promise<{ status: number; ms: number; bytes: number; cookie?: string; json?: any }> {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const t0 = performance.now();
    const r = http.request({ host: BASE.hostname, port: BASE.port, path, method, headers: { cookie, 'x-requested-with': 'ezentix', 'accept-encoding': 'gzip, deflate, br', ...(data ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let bytes = 0; const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => { bytes += c.length; chunks.push(c); });
      res.on('end', () => {
        const ms = performance.now() - t0;
        const set = res.headers['set-cookie']?.[0]?.split(';')[0];
        let json: any;
        if (!res.headers['content-encoding']) try { json = JSON.parse(Buffer.concat(chunks).toString()); } catch { /* not json */ }
        resolve({ status: res.statusCode!, ms, bytes, cookie: set, json });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}
async function login(path: string, email: string) {
  const r = await req('POST', path, '', { email, password: PW });
  if (r.status !== 200) throw new Error(`login ${email} ${r.status}`);
  return r.cookie!;
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

const sales = await login('/api/auth/login', 'sales1@perf.test');
const admin = await login('/api/auth/login', 'admin@perf.test');
const owner = await login('/api/c/auth/login', 'owner1@perf.test');
const cases: [string, string, string][] = [
  ['sales', 'auth/me', '/api/auth/me'],
  ['sales', 'notifications', '/api/notifications'],
  ['sales', 'sp/home', '/api/sp/home'],
  ['sales', 'sp/tasks', '/api/sp/tasks'],
  ['sales', 'sp/tasks (app: paged)', '/api/sp/tasks?cat=today&limit=30'],
  ['sales', 'sp/followups (app: paged)', '/api/sp/followups?limit=30'],
  ['sales', 'notifications/unread (badge)', '/api/notifications/unread'],
  ['sales', 'sp/my-customers', '/api/sp/my-customers?limit=20'],
  ['sales', 'sp/customers (legacy)', '/api/sp/customers'],
  ['sales', 'sp/dashboard (legacy)', '/api/sp/dashboard'],
  ['sales', 'sp/followups', '/api/sp/followups'],
  ['sales', 'sp/workspace', '/api/sp/customers/1/workspace'],
  ['sales', 'sp/performance', '/api/sp/performance'],
  ['sales', 'customers list', '/api/customers?page=1'],
  ['admin', 'dashboard (month)', '/api/dashboard?range=month'],
  ['admin', 'dashboard (all)', '/api/dashboard?range=all'],
  ['admin', 'sales-team', '/api/sales-team'],
  ['admin', 'sales-team/visits', '/api/sales-team/visits'],
  ['admin', 'customers list', '/api/customers?page=1'],
  ['admin', 'customers search', '/api/customers?search=Business%201999'],
  ['admin', 'customer detail', '/api/customers/1'],
  ['admin', 'followups', '/api/followups'],
  ['admin', 'approvals', '/api/approvals'],
  ['admin', 'projects', '/api/projects'],
  ['admin', 'invoices', '/api/invoices'],
  ['admin', 'tickets', '/api/tickets'],
  ['admin', 'notifications', '/api/notifications'],
  ['admin', 'directory', '/api/directory'],
  ['customer', 'c/dashboard', '/api/c/dashboard'],
  ['customer', 'c/project', '/api/c/project'],
  ['customer', 'c/billing', '/api/c/billing'],
];
const cookies: Record<string, string> = { sales, admin, customer: owner };
const out: Record<string, { ms: number; bytes: number; status: number }> = {};
for (const [who, name, path] of cases) {
  const times: number[] = []; let last = { status: 0, bytes: 0 };
  await req('GET', path, cookies[who]); // warm-up
  for (let i = 0; i < RUNS; i++) { const r = await req('GET', path, cookies[who]); times.push(r.ms); last = r; }
  out[`${who}: ${name}`] = { ms: Math.round(median(times) * 10) / 10, bytes: last.bytes, status: last.status };
}
for (const [asset, path] of [['admin app', '/'], ['sales app', '/sales/'], ['customer app', '/customer/']]) {
  const html = await req('GET', path);
  out[`static: ${asset} html`] = { ms: Math.round(html.ms * 10) / 10, bytes: html.bytes, status: html.status };
}
if (process.env.BENCH_OUT) { mkdirSync(dirname(process.env.BENCH_OUT), { recursive: true }); writeFileSync(process.env.BENCH_OUT, JSON.stringify(out, null, 1)); }
const before = process.env.BENCH_COMPARE ? JSON.parse(readFileSync(process.env.BENCH_COMPARE, 'utf8')) : null;
const kb = (b: number) => (b / 1024).toFixed(1).padStart(7);
console.log(before ? 'endpoint'.padEnd(40) + 'before ms   after ms   before KB   after KB' : 'endpoint'.padEnd(40) + '      ms        KB  status');
for (const [k, v] of Object.entries(out)) {
  if (before?.[k]) console.log(k.padEnd(40) + String(before[k].ms).padStart(9) + String(v.ms).padStart(11) + kb(before[k].bytes).padStart(12) + kb(v.bytes).padStart(11) + (v.status !== 200 ? `  [${v.status}]` : ''));
  else console.log(k.padEnd(40) + String(v.ms).padStart(8) + kb(v.bytes).padStart(10) + String(v.status).padStart(8));
}
