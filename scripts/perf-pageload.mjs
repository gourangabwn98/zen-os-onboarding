/**
 * Real-browser page-load timing (Chrome via playwright-core) on a throttled mobile profile:
 * Slow 4G (≈1.6 Mbit/s down, 150 ms latency) and a 4× slower CPU, like an ordinary Android phone.
 * Measures, per portal: time until real data is on screen on a COLD first visit, time on a REVISIT inside the app,
 * and JavaScript bytes transferred. Needs a running server with the perf dataset (scripts/perf-seed.ts).
 *
 *   LOAD_URL=http://localhost:4200 CHROME_PATH=... node scripts/perf-pageload.mjs
 *   BEFORE_DIR=<folder with an older build's web/dist and customer-portal/dist> serves those bundles instead,
 *   against the same API, to compare frontends.
 */
import { chromium } from 'playwright-core';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import http from 'node:http';

const API = process.env.LOAD_URL || 'http://localhost:4200';
let URL_ = API;
const BEFORE = process.env.BEFORE_DIR;
const RUNS = Number(process.env.LOAD_RUNS || 3);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' });
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const portals = [
  { name: 'Admin Panel', base: '/', login: ['/api/auth/login', 'admin@perf.test'], ready: '[data-testid^=stat-]', other: '/customers', dist: 'web/dist', prefix: '' },
  { name: 'Salesman Portal', base: '/sales/', login: ['/api/auth/login', 'sales1@perf.test'], ready: '#nba', other: '/sales/customers', dist: 'salesman-portal/dist', prefix: '/sales' },
  { name: 'Customer Portal', base: '/customer/', login: ['/api/c/auth/login', 'owner1@perf.test'], ready: '.hero-row', other: '/customer/billing', dist: 'customer-portal/dist', prefix: '/customer' },
];
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function measure(p) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const r = await context.request.post(URL_ + p.login[0], { data: { email: p.login[1], password: 'Perf-pass-2026' }, headers: { 'x-requested-with': 'ezentix' } });
  if (!r.ok()) throw new Error(`login ${p.login[1]} ${r.status()}`);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let jsBytes = 0; const js = new Set();
  cdp.on('Network.responseReceived', (e) => { if (e.response.url.endsWith('.js')) js.add(e.requestId); });
  cdp.on('Network.loadingFinished', (e) => { if (js.has(e.requestId)) jsBytes += e.encodedDataLength; });
  let t0 = Date.now();
  await page.goto(URL_ + p.base);
  await page.locator(p.ready).first().waitFor({ timeout: 60000 });
  const cold = Date.now() - t0;
  // Revisit inside the app: open another screen, then come back to the first one.
  await page.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, p.other);
  await page.waitForTimeout(2500);
  t0 = Date.now();
  await page.evaluate((to) => { history.back(); }, p.base);
  await page.locator(p.ready).first().waitFor({ timeout: 60000 });
  const revisit = Date.now() - t0;
  await context.close();
  return { cold, revisit, jsKB: Math.round(jsBytes / 1024) };
}

if (BEFORE) {
  // A real HTTP server for the older build (uncompressed, no cache headers — as the old backend served it), so the
  // browser's network throttling applies to it exactly as to the current server. /api is forwarded to the backend.
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      const t = new URL(API);
      const fwd = http.request({ host: t.hostname, port: t.port, path: req.url, method: req.method, headers: { ...req.headers, host: t.host, 'accept-encoding': 'identity' } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      return req.pipe(fwd);
    }
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const p = portals.find((x) => x.prefix && path.startsWith(x.prefix)) ?? portals[0];
    const rel = p.prefix ? path.slice(p.prefix.length) : path;
    let file = join(BEFORE, p.dist, rel === '/' || rel === '' || !extname(rel) ? 'index.html' : rel);
    if (!existsSync(file)) file = join(BEFORE, p.dist, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, ok));
  URL_ = `http://localhost:${server.address().port}`;
  process.on('exit', () => server.close());
}
console.log(`${BEFORE ? 'BEFORE (old bundles)' : 'AFTER'} — Slow 4G + 4× CPU, median of ${RUNS}`);
for (const p of portals) {
  if (BEFORE && !existsSync(join(BEFORE, p.dist))) { console.log(`${p.name.padEnd(18)} (no older build available)`); continue; }
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await measure(p));
  console.log(`${p.name.padEnd(18)} first visit ${String(median(runs.map((r) => r.cold))).padStart(6)} ms   revisit ${String(median(runs.map((r) => r.revisit))).padStart(5)} ms   JS ${median(runs.map((r) => r.jsKB))} KB`);
}
await browser.close();
process.exit(0);
