/**
 * Opens every main screen of the Admin Panel, the Salesman Portal and the Customer Portal in a real browser (phone and desktop) and checks:
 * the page's code loads (lazy chunks), data appears (no skeleton left), no error box, no script error, no server
 * error, no sideways scrolling. Uses the perf dataset (scripts/perf-seed.ts) on a running server.
 *
 *   SMOKE_URL=http://localhost:4200 CHROME_PATH=... node tests/portals.smoke.mjs
 */
import { chromium } from 'playwright-core';

const URL_ = process.env.SMOKE_URL || 'http://localhost:4200';
const PW = process.env.SMOKE_PASSWORD || 'Perf-pass-2026';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' });
const passed = [], problems = [];
const suites = [
  { name: 'admin', login: ['/api/auth/login', 'admin@perf.test'], routes: ['/', '/customers', '/customers/1', '/followups', '/sales-team', '/approvals', '/notifications', '/projects', '/invoices', '/tickets', '/reports', '/process', '/employees', '/roles', '/audit', '/communication', '/payments'] },
  { name: 'salesman', login: ['/api/auth/login', 'sales1@perf.test'], routes: ['/sales/', '/sales/customers', '/sales/tasks', '/sales/followups', '/sales/notifications', '/sales/performance', '/sales/help', '/sales/help/visit', '/sales/customers/new', '/sales/profile'] },
  { name: 'customer', login: ['/api/c/auth/login', 'owner1@perf.test'], routes: ['/customer/', '/customer/project', '/customer/requirements', '/customer/documents', '/customer/proposals', '/customer/billing', '/customer/support', '/customer/profile', '/customer/buy'] },
];
for (const s of suites) for (const [vp, size] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1366, height: 768 }]]) {
  const context = await browser.newContext({ viewport: size });
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(`script error: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) errs.push(`server ${r.status()} ${r.url()}`); });
  const r = await context.request.post(URL_ + s.login[0], { data: { email: s.login[1], password: PW }, headers: { 'x-requested-with': 'ezentix' } });
  if (!r.ok()) throw new Error(`login ${s.login[1]}: ${r.status()}`);
  // First load, then navigate inside the app (lazy page code + cached data), like a user would.
  await page.goto(URL_ + s.routes[0]);
  for (const route of s.routes) {
    errs.length = 0;
    const before = route === s.routes[0] ? null : await page.evaluate(() => document.querySelector('main')?.innerHTML ?? '');
    await page.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, route);
    const t0 = Date.now();
    try {
      // The new screen must replace the previous one (not just still be showing it) and finish loading.
      await page.waitForFunction((prev) => { const m = document.querySelector('main'); return !!m && (prev === null || m.innerHTML !== prev) && !m.querySelector('.skeleton, [aria-busy=true]') && m.textContent.trim().length > 20; }, before, { timeout: 15000 });
    } catch { errs.push('content did not appear within 15 s'); }
    const ms = Date.now() - t0;
    const bad = await page.locator('main .alert.bad[role=alert]').count();
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (bad) errs.push('error box shown');
    if (scroll > 1) errs.push(`sideways scroll ${scroll}px`);
    (errs.length ? problems : passed).push(`${s.name} ${vp} ${route} (${ms} ms)${errs.length ? ': ' + errs.join('; ') : ''}`);
  }
  await context.close();
}
await browser.close();
for (const p of passed) console.log('✓ ' + p);
for (const p of problems) console.log('✗ ' + p);
console.log(`\n${passed.length} passed, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
