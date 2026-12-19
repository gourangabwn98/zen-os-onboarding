/**
 * Online payments in a REAL browser, phone and desktop, against the real server with a stand-in PhonePe page.
 *   1. MONGODB_DB=ezentix_perf SCALE=0.05 npx tsx scripts/perf-seed.ts     2. start the server as described in tests/support/preload.ts
 *   3. SMOKE_URL=http://localhost:4200 CHROME_PATH=... node tests/payments.browser.mjs
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.SMOKE_URL || 'http://localhost:4200', PW = 'Perf-pass-2026', SHOTS = process.env.SHOTS || 'var/screenshots/payments';
mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' });
const passed = [], problems = [];
const check = (ok, msg) => { (ok ? passed : problems).push(msg); };
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 768 };
async function open(size, login) {
  const context = await browser.newContext({ viewport: size, colorScheme: 'light' });
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => problems.push(`script error: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`server ${r.status()} ${r.url()}`); });
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/.test(m.text())) problems.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  if (login) { const r = await context.request.post(BASE + login[0], { data: { email: login[1], password: PW }, headers: { 'x-requested-with': 'ezentix' } }); if (!r.ok()) throw new Error(`login ${r.status()}`); }
  return { page, context };
}
const look = async (page, name) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(over <= 1, `${name}: no sideways scroll (${over}px)`);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const section = async (name, fn) => { try { await fn(); } catch (e) { problems.push(`${name}: ${String(e.message).split('\n')[0]}`); } };

await section('products', async () => {
  const { page, context } = await open(DESK, ['/api/auth/login', 'admin@perf.test']);
  await page.goto(BASE + '/payments');
  await page.click('[data-testid=tab-products]');
  for (const [en, bn, price] of [['Zen OS Setup', 'Zen OS সেটআপ', '11800'], ['Website Care Plan', 'Website দেখভাল', '2360']]) {
    if (await page.locator(`td:has-text("${en}")`).count()) continue;
    await page.click('[data-testid=open-product]');
    await page.fill('#product-name_en', en); await page.fill('#product-name_bn', bn); await page.fill('#product-price', price);
    await page.click('[data-testid=form-product] button[type=submit]');
    await page.locator(`td:has-text("${en}")`).first().waitFor();
  }
  check(true, 'staff can add products in the Admin Panel');
  await look(page, 'admin-products'); await context.close();
});

let paidNumber = '', paidToken = '';
async function checkout(page, { lang = 'en', how, email = 'buyer@example.test' }) {
  await page.goto(BASE + '/customer/buy');
  if (lang === 'bn') await page.click('button[lang=bn]');
  await page.locator('.plan').first().click();
  await page.fill('#buy-name', 'Anita Roy'); await page.fill('#buy-email', email); await page.fill('#buy-phone', '98765 00001');
  await page.check('.consent input');
  await page.click('[data-testid=pay-now]');
  await page.waitForURL(/\/pay\//);
  const info = { amount: await page.textContent('#amount'), ref: await page.textContent('#ref') };
  await page.click(how); await page.waitForURL(/\/customer\/payment\//);
  return info;
}
for (const [vp, size] of [['phone', PHONE], ['desktop', DESK]]) await section(`checkout ${vp}`, async () => {
  const { page, context } = await open(size);
  await page.goto(BASE + '/customer/buy'); await page.locator('.plan').first().waitFor();
  await page.locator('.plan').first().click(); await page.click('[data-testid=pay-now]');
  await page.locator('small.err').first().waitFor();
  check((await page.locator('small.err').count()) === 3, `${vp}: missing name, email and phone are pointed out`);
  await look(page, `buy-${vp}`);
  const info = await checkout(page, { how: '#ok' });
  check(info.amount === '1180000', `${vp}: PhonePe receives the server's price in paise (${info.amount})`);
  check(info.ref.replace(/\/$/, '') === BASE, `${vp}: PhonePe sees the site address as referrer (${info.ref})`);
  await page.locator('[data-testid=order-status].good').waitFor();
  await page.locator('[data-testid=sent-email] .good').waitFor(); await page.locator('[data-testid=sent-whatsapp] .good').waitFor();
  check(true, `${vp}: paid order shows success with email and WhatsApp sent`);
  paidNumber = (await page.locator('.sum').textContent()).match(/ORD-\d+-\d+/)[0]; paidToken = page.url();
  await look(page, `paid-${vp}`); await context.close();
});
await section('failed and closed', async () => {
  const { page, context } = await open(PHONE);
  await checkout(page, { how: '#fail', lang: 'bn' });
  await page.locator('[data-testid=order-status].bad').waitFor();
  check(!(await page.locator('[data-testid=sent-email]').count()), 'a failed payment shows no confirmation messages');
  check(/Payment হয়নি/.test(await page.textContent('h1')), 'the result page is in Bengali'); await look(page, 'failed-bn-phone');
  await page.goto(BASE + '/customer/buy'); await page.locator('.hero').waitFor(); await look(page, 'buy-bn-phone'); await page.click('button:has-text("EN")');
  await checkout(page, { how: '#close' });
  await page.locator('a:has-text("Continue to payment")').waitFor(); await look(page, 'pending-phone');
  await page.click('a:has-text("Continue to payment")'); await page.waitForURL(/\/pay\//); await page.click('#ok');
  await page.locator('[data-testid=order-status].good').waitFor();
  check(true, 'a closed checkout can be continued and then succeeds');
  await page.goto(BASE + '/customer/payment/not-a-real-link'); await page.locator('.alert.bad').waitFor();
  check(true, 'an unknown link shows a clear message'); await context.close();
});
await section('invoice', async () => {
  const { page, context } = await open(PHONE, ['/api/c/auth/login', 'owner1@perf.test']);
  await page.goto(BASE + '/customer/billing'); await page.locator('main h1').waitFor(); await page.waitForFunction(() => !document.querySelector('.skeleton'));
  await look(page, 'billing-phone');
  const pay = page.locator('[data-testid^=pay-invoice-]'), before = await pay.count();
  if (!before) { problems.push('invoice: the test customer has no open invoice to pay'); return; }
  await pay.first().click(); await page.waitForURL(/\/pay\//); await page.click('#ok');
  await page.locator('[data-testid=order-status].good').waitFor();
  await page.click('a:has-text("Go to Billing")'); await page.locator('main .card').first().waitFor();
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid^=pay-invoice-]').length === n - 1, before);
  check(true, 'a signed-in customer pays an invoice and it becomes paid'); await context.close();
});
for (const [vp, size] of [['phone', PHONE], ['desktop', DESK]]) await section(`admin ${vp}`, async () => {
  const { page, context } = await open(size, ['/api/auth/login', 'admin@perf.test']);
  await page.goto(BASE + '/payments'); await page.fill('[data-testid=order-search]', paidNumber);
  await page.waitForFunction((n) => { const r = document.querySelectorAll('tbody tr'); return r.length === 1 && r[0].textContent.includes(n); }, paidNumber);
  check(true, `${vp}: a transaction is found by order ID`); await look(page, `transactions-${vp}`);
  await page.click(`a:has-text("${paidNumber}")`); await page.locator('h1:has-text("ORD-")').waitFor(); await page.waitForTimeout(300); await look(page, `transaction-${vp}`);
  if (vp === 'desktop') {
    await page.click('[data-testid=open-refund]'); await page.fill('#refund-amount', '1000'); await page.fill('#refund-reason', 'Browser test');
    await page.click('[data-testid=form-refund] button[type=submit]'); await page.locator('h1 .badge:has-text("Partly refunded")').waitFor();
    check(true, 'a part refund works from the Admin Panel');
    const x = await context.request.get(BASE + '/api/payments/export?format=xlsx'); check(x.ok() && (await x.body()).subarray(0, 2).toString() === 'PK', 'the Excel export downloads');
  }
  await page.goto(BASE + '/payments'); await page.click('[data-testid=tab-analytics]'); await page.locator('.dc-plot i').first().waitFor(); await page.locator('.dc-plot > div').last().hover(); await page.locator('.dc-tip').waitFor(); await look(page, `analytics-${vp}`);
  await page.click('[data-testid=tab-settings]'); await page.locator('[data-testid=switch-payments]').waitFor(); await look(page, `settings-${vp}`);
  await page.goto(BASE + '/communication');
  for (const p of ['phonepe', 'email', 'whatsapp']) { const card = page.locator(`section.card:has([data-testid=state-${p}])`); await card.waitFor(); await card.locator('button:has-text("Test connection")').click(); await page.locator(`[data-testid=state-${p}] .good`).waitFor(); }
  check(true, `${vp}: connection tests turn each provider to Connected`); await look(page, `connections-${vp}`);
  await page.click('[data-testid=tab-outbox]'); await page.fill('[data-testid=outbox-search]', paidNumber); await page.waitForFunction((n) => { const r = document.querySelectorAll('tbody tr'); return r.length === 2 && r[0].textContent.includes(n); }, paidNumber); check(true, `${vp}: exactly two messages for one purchase`); await look(page, `outbox-${vp}`);
  await page.click('[data-testid=tab-templates]'); await page.click('[data-testid=preview-purchase_confirmed]'); await page.locator('.mailframe').waitFor();
  await page.frameLocator('.mailframe').locator('h1').waitFor(); check(true, `${vp}: the email preview renders`); await look(page, `preview-${vp}`);
  await page.click('[data-testid=tab-meta]'); await page.locator('.wabubble').first().waitFor(); await look(page, `meta-${vp}`); await context.close();
});
await browser.close();
for (const p of passed) console.log('✓ ' + p);
for (const p of problems) console.log('✗ ' + p);
console.log(`\n${passed.length} passed, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
