/**
 * Drives the real web app in Chrome through the whole business process.
 * Needs a running server with the development seed. Set E2E_URL and E2E_PASSWORD.
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const URL_ = process.env.E2E_URL || 'http://localhost:4000';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) throw new Error('Set E2E_PASSWORD to the SEED_PASSWORD you used.');
const SHOTS = process.env.E2E_SHOTS || 'var/screenshots';
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const problems = [];
const passed = [];
const users = {};
const DESKTOP = { width: 1280, height: 850 }, PHONE = { width: 390, height: 844 };
const PDF = { name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fictional confirmation') };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const later = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);

async function as(role, viewport = DESKTOP) {
  if (users[role]) return users[role];
  const context = await browser.newContext({ viewport, colorScheme: 'light' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => problems.push(`${role}: script error ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`${role}: server ${r.status()} ${r.url()}`); });
  await page.goto(URL_);
  await page.fill('#email', `demo.${role}@example.test`);
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  await page.locator('.shell').waitFor();
  return (users[role] = page);
}
const go = async (page, path) => { await page.goto(URL_ + path); await page.locator('main h1').first().waitFor(); };
const button = (page, name) => page.getByRole('button', { name, exact: true });
/** Waits until the last change is visible before moving on. */
const see = (page, text) => page.locator('main').getByText(text, { exact: false }).first().waitFor();

async function fill(page, scope, prefix, values) {
  for (const [key, value] of Object.entries(values)) {
    const el = scope.locator(`#${prefix}-${key}`);
    const tag = await el.evaluate((n) => (n.tagName === 'INPUT' ? n.type : n.tagName.toLowerCase()));
    if (tag === 'select') await el.selectOption(String(value));
    else if (tag === 'file') await el.setInputFiles(value);
    else if (tag === 'checkbox') await el.setChecked(value);
    else if (tag === 'div') await el.getByRole('button', { name: value, exact: true }).click();
    else await el.fill(String(value));
  }
}
async function form(page, name, values, opener = `[data-testid="open-${name}"]`) {
  const box = page.locator(`[data-testid="form-${name}"]`);
  if (!(await box.count())) await page.locator(opener).first().click();
  await fill(page, box, name, values);
  await box.locator('button[type=submit]').click();
  await Promise.race([box.waitFor({ state: 'detached' }), box.locator('.alert.bad').waitFor().then(async () => { throw new Error(`form ${name}: ${await box.locator('.alert.bad').innerText()}`); })]);
}
async function approve(role, type) {
  const page = await as(role);
  await go(page, '/approvals');
  await form(page, `approve-${type}`, {});
}
async function step(name, fn) {
  try { await fn(); passed.push(name); console.log('✓', name); }
  catch (e) {
    console.log('✗', name, '\n ', e.message.split('\n').slice(0, 4).join('\n  '));
    let n = 0;
    for (const [role, p] of Object.entries(users)) await p.screenshot({ path: `${SHOTS}/fail-${n++}-${role}.png` }).catch(() => {});
    await browser.close();
    process.exit(1);
  }
}

let customer, project;
const NAME = `Browser Test Cafe ${Date.now() % 100000}`;

await step('sign-in screen has the EN | বাংলা toggle at the top right', async () => {
  const context = await browser.newContext({ viewport: PHONE });
  const page = await context.newPage();
  await page.goto(URL_);
  await page.locator('#email').waitFor();
  const box = await page.locator('.toggles').boundingBox();
  if (!(box.y < 60 && PHONE.width - (box.x + box.width) < 30)) throw new Error('toggle is not top right: ' + JSON.stringify(box));
  await page.click('[data-testid=lang-bn]');
  await page.getByRole('button', { name: 'Password ভুলে গেছি' }).waitFor();
  await page.screenshot({ path: `${SHOTS}/login-bn-phone.png` });
  await page.reload();
  await page.getByRole('button', { name: 'Password ভুলে গেছি' }).waitFor(); // choice is remembered
  await page.click('[data-testid=lang-en]');
  await page.getByRole('button', { name: 'Forgot password' }).waitFor();
  await context.close();
});

await step('salesperson adds a lead on a phone', async () => {
  const page = await as('sales', PHONE);
  await go(page, '/customers/new');
  const f = page.locator('[data-testid=lead-form]');
  await button(page, 'Save lead').click();
  await see(page, 'Fill in the fields marked below.');
  await fill(page, f, 'f', { business_name: `${NAME} (fictional)`, restaurant_name: NAME, phone: String(8000000000 + (Date.now() % 100000000)), city: 'Demo Town' });
  await button(page, 'Save lead').click();
  await page.waitForURL(/\/customers\/\d+$/);
  customer = page.url().split('/').pop();
});

await step('field visit: draft survives a reload, missing fields are listed, then it submits', async () => {
  const page = await as('sales');
  await button(page, 'Field visit').click();
  await page.waitForURL(/\/visits\/\d+/);
  const main = page.locator('main');
  const to = (k) => page.click(`[data-testid=step-${k}]`);
  await fill(page, main, 'info', { visit_at: `${today}T11:00`, visit_type: 'first', purpose: 'Browser discovery', result: 'requirements' });
  await page.locator('[data-testid=save-state]').getByText(/✓ Saved/).waitFor();
  await page.reload();
  await page.locator('#info-purpose').waitFor();
  if ((await page.inputValue('#info-purpose')) !== 'Browser discovery') throw new Error('draft was lost');
  await to('review');
  await page.locator('[data-testid=missing-list]').waitFor();
  await to('info');
  await fill(page, main, 'info', { notes: 'Owner explained the flow.' });
  await to('profile');
  await fill(page, main, 'profile', { category: 'Cafe', outlets: 1, dine_in: 'Yes', takeaway: 'Yes', online_orders: 'No', home_delivery: 'Not sure', difficulties: 'Orders get lost' });
  await to('tech');
  await fill(page, main, 'tech', { has_desktop: 'No', has_laptop: 'No', has_android: 'Yes', internet_stable: 'Yes' });
  await to('printing');
  await fill(page, main, 'printing', { printer_count: 1 });
  await page.click('[data-testid=add-printer]');
  await fill(page, main, 'printer0', { purpose: 'kitchen', model: 'unknown', connection: 'lan', paper: '80' });
  await to('android');
  await fill(page, main, 'android', { wants_android_print: 'Yes', admin_device: 'Counter phone' });
  await to('modules');
  await page.click('[data-testid=need-pos-required]');
  await fill(page, main, 'pos', { priority: 'high', acceptance: 'A table bill can be made' });
  await page.click('[data-testid=lang-bn]');
  await see(page, 'কোন কোন module');
  if ((await page.inputValue('#pos-acceptance')) !== 'A table bill can be made') throw new Error('language switch lost typed text');
  await page.screenshot({ path: `${SHOTS}/visit-modules-bn-phone.png` });
  await page.click('[data-testid=lang-en]');
  await to('review');
  await see(page, 'All mandatory fields are filled.');
  await page.click('[data-testid=submit-visit]');
  await page.waitForURL(new RegExp(`/customers/${customer}$`));
  await see(page, 'Requirement Collection');
});

await step('project manager adds pre-sales to the team', async () => {
  const page = await as('pm');
  await go(page, `/customers/${customer}`);
  const id = await page.locator('#assign-user_id').count();
  if (!id) await page.click('[data-testid=open-assign]');
  const value = await page.locator('#assign-user_id option', { hasText: 'Demo Pre-Sales' }).getAttribute('value');
  await form(page, 'assign', { user_id: value, as: 'team' });
});

let crdUrl;
await step('pre-sales prepares the CRD; review is blocked until it is complete', async () => {
  const page = await as('presales');
  await go(page, `/customers/${customer}`);
  await page.click('[data-testid=tab-sales]');
  await button(page, 'Create CRD').click();
  await page.waitForURL(/\/crds\/\d+/);
  crdUrl = page.url().replace(URL_, '');
  await button(page, 'Send for internal review').click();
  await see(page, 'Complete before review');
  await form(page, 'crd-text', { problems: 'Orders are lost.', solution: 'Zen OS billing.', exclusions: 'Hardware.' });
  await go(page, `/customers/${customer}`);
  await page.click('[data-testid=tab-requirements]');
  const names = await page.locator('[data-testid^=open-criteria-]').evaluateAll((els) => els.map((e) => e.dataset.testid.replace('open-', '')));
  for (const name of names) {
    await page.click(`[data-testid=open-${name}]`);
    const box = page.locator(`[data-testid=form-${name}]`);
    const acceptance = box.locator(`[id="${name}-acceptance"]`);
    if (!(await acceptance.inputValue())) await acceptance.fill('Agreed behaviour can be shown in a demo.');
    await box.locator('button[type=submit]').click();
    await box.waitFor({ state: 'detached' });
  }
  await go(page, crdUrl);
  await button(page, 'Pull latest requirements').click();
  await page.waitForLoadState('networkidle');
  await button(page, 'Send for internal review').click();
  await see(page, 'Waiting for approval');
});

await step('internal review, technical assessment and feasibility approval', async () => {
  await approve('pm', 'crd_review');
  const tech = await as('tech_lead');
  await go(tech, `/customers/${customer}`);
  await tech.click('[data-testid=tab-requirements]');
  const testid = await tech.locator('[data-testid^=open-assess-]').first().getAttribute('data-testid');
  const name = testid.replace('open-', '');
  await form(tech, name, { feasibility: 'implemented', complexity: 'low' });
  await see(tech, 'Implemented');
  await approve('tech_lead', 'feasibility');
});

await step('customer approval of the CRD with a signed file, and PDF download', async () => {
  const page = await as('presales');
  await go(page, crdUrl);
  await form(page, 'crd-decision', { approved: true, confirmed_by: 'Fictional Owner', method: 'signed_document', file: PDF });
  await see(page, 'Approved by the customer');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: '⬇ PDF (বাংলা)' }).click()]);
  await download.saveAs(`${SHOTS}/crd-bn.pdf`);
});

let quoteUrl;
await step('quotation is drafted, approved, sent and accepted', async () => {
  const sales = await as('sales');
  await go(sales, `/customers/${customer}`);
  await sales.click('[data-testid=tab-sales]');
  await sales.click('[data-testid=open-quotation]');
  const q = sales.locator('[data-testid=quotation-form]');
  await q.locator('input[name=title]').fill('Zen OS for Browser Test Cafe');
  await q.locator('input[name=valid_until]').fill(later);
  await q.locator('input[name=item-desc]').fill('POS billing (test figure)');
  await q.locator('input[name=item-price]').fill('1000');
  await q.locator('textarea[name=milestones]').fill('Advance | 50\nDelivery | 50');
  await q.locator('input[name=timeline]').fill('Test timeline');
  await q.locator('textarea[name=support_terms]').fill('Test terms');
  await q.locator('textarea[name=exclusions]').fill('Hardware');
  await q.locator('button[type=submit]').click();
  await sales.waitForURL(/\/quotations\/\d+/);
  quoteUrl = sales.url().replace(URL_, '');
  await button(sales, 'Send for approval').click();
  await see(sales, 'Waiting for approval');
  await approve('super_admin', 'quotation');
  await go(sales, quoteUrl);
  await button(sales, 'Mark as sent').click();
  await form(sales, 'accept', { confirmed_by: 'Fictional Owner', method: 'signed_document', file: PDF });
  await form(sales, 'agreement', { signatory: 'Fictional Owner', signed_on: today, method: 'signed_document', file: PDF });
  await approve('super_admin', 'agreement');
});

await step('handover checklist, approval and development start', async () => {
  const sales = await as('sales');
  await go(sales, `/customers/${customer}`);
  await sales.click('[data-testid=tab-sales]');
  await button(sales, 'Start handover').click();
  await sales.waitForURL(/\/projects\/\d+/);
  project = sales.url().replace(URL_, '');
  await button(sales, 'Submit handover for approval').click();
  await see(sales, 'Handover is incomplete');
  await sales.click('[data-testid=open-people]');
  const pick = async (key, name) => sales.locator(`#people-${key} option`, { hasText: name }).getAttribute('value');
  await form(sales, 'people', { pm_id: await pick('pm_id', 'Demo Project Manager'), tl_id: await pick('tl_id', 'Demo Technical Lead'), developer_id: await pick('developer_id', 'Demo Developer'), target_date: later });
  for (const k of ['customer_verified', 'scope_confirmed', 'exclusions_confirmed', 'payment_confirmed']) {
    await sales.click(`[data-testid=check-${k}]`);
    await sales.locator(`[data-testid=check-${k}]:checked`).waitFor();
  }
  await button(sales, 'Submit handover for approval').click();
  await see(sales, 'An approval is waiting.');
  await approve('tech_lead', 'handover');
});

await step('development, a task, and QA', async () => {
  const pm = await as('pm');
  await go(pm, project);
  await button(pm, 'Start development').click();
  await see(pm, 'Send to internal testing');
  await pm.click('[data-testid=tab-tasks]');
  await form(pm, 'task', { title: 'Configure billing' });
  await see(pm, 'Configure billing');
  await pm.click('[data-testid=tab-overview]');
  await pm.click('[data-testid=open-team]');
  const qaId = await pm.locator('#team-user_id option', { hasText: 'Demo QA' }).getAttribute('value');
  await form(pm, 'team', { user_id: qaId });
  await button(pm, 'Send to internal testing').click();
  await see(pm, 'Ready for customer demo');
  const qa = await as('qa');
  await go(qa, project);
  await qa.click('[data-testid=tab-qa]');
  await qa.click('[data-testid=open-test]');
  const req = await qa.locator('#test-requirement_id option').nth(1).getAttribute('value');
  await form(qa, 'test', { requirement_id: req, scenario: 'Make a table bill', expected: 'Bill shows the right total' });
  const result = (await qa.locator('[data-testid^=open-result-]').first().getAttribute('data-testid')).replace('open-', '');
  await form(qa, result, { result: 'pass', actual: 'Total correct' });
  await see(qa, 'Pass');
});

await step('demo, customer acceptance and release', async () => {
  const pm = await as('pm');
  await go(pm, project);
  await button(pm, 'Ready for customer demo').click();
  await see(pm, 'Start customer review');
  await pm.click('[data-testid=tab-acceptance]');
  await form(pm, 'demo', { held_on: today, attendees: 'Owner', feedback: 'Shown' });
  await pm.click('[data-testid=tab-overview]');
  await button(pm, 'Start customer review').click();
  await pm.locator('.pagehead').getByText('Customer Review').waitFor();
  await pm.click('[data-testid=tab-acceptance]');
  await form(pm, 'acceptance', { accepted: true, confirmed_by: 'Fictional Owner', method: 'signed_document', file: PDF });
  await pm.click('[data-testid=tab-overview]');
  await button(pm, 'Ask for release approval').click();
  await see(pm, 'An approval is waiting.');
  await approve('tech_lead', 'release');
});

await step('delivery is blocked until Android printing is validated, then completes', async () => {
  const support = await as('support');
  await go(support, project);
  await support.click('[data-testid=tab-delivery]');
  for (const k of ['production_config', 'customer_account', 'staff_accounts', 'training_customer', 'training_admin', 'printer_setup', 'documentation', 'support_shared']) {
    await support.click(`[data-testid=check-${k}]`);
    await support.locator(`[data-testid=check-${k}]:checked`).waitFor();
  }
  await form(support, 'delivery', { delivery_date: today, version: '1.0-test' });
  await form(support, 'delivery-acceptance', { accepted: true, confirmed_by: 'Fictional Owner', method: 'signed_document', file: PDF });
  await button(support, 'Submit delivery for approval').click();
  await see(support, 'Android printing compatibility verified');
  await support.locator('main .alert.bad').waitFor();
  const tech = await as('tech_lead');
  await go(tech, `/customers/${customer}`);
  await tech.click('[data-testid=tab-requirements]');
  await button(tech, 'Record Android validation').click();
  const box = tech.locator('form', { hasText: 'Record Android validation' });
  await box.locator('select').selectOption('alternative_required');
  await box.locator('textarea').fill('Browser test fixture: counter fallback agreed after test.');
  await box.locator('button[type=submit]').click();
  await box.waitFor({ state: 'detached' });
  await go(support, project);
  await support.click('[data-testid=tab-delivery]');
  await button(support, 'Submit delivery for approval').click();
  await support.waitForTimeout(500);
  await approve('super_admin', 'delivery_acceptance');
});

await step('invoice, approval, payment; ticket; dashboard numbers', async () => {
  const finance = await as('finance');
  await go(finance, '/invoices');
  const option = await finance.locator('[data-testid=invoice-customer] option', { hasText: NAME }).getAttribute('value');
  await finance.selectOption('[data-testid=invoice-customer]', option);
  await finance.locator('input[name=item-desc]').fill('Test line');
  await finance.locator('input[name=item-price]').fill('500');
  await form(finance, 'invoice', { invoice_date: today, due_date: later });
  await finance.locator('tbody a').first().click();
  await finance.waitForURL(/\/invoices\/\d+/);
  const url = finance.url().replace(URL_, '');
  await button(finance, 'Send for approval').click();
  await see(finance, 'Pending approval');
  await approve('super_admin', 'invoice');
  await go(finance, url);
  await form(finance, 'payment', { amount: 500, method: 'cash', paid_on: today });
  await see(finance, 'Paid');

  const support = await as('support');
  await go(support, `/customers/${customer}`);
  await support.click('[data-testid=tab-care]');
  await button(support, 'New ticket').click();
  const box = support.locator('form', { hasText: 'New ticket' });
  await box.locator('input[type=text]').fill('Printer stopped (test)');
  await box.locator('select').first().selectOption('printing');
  await box.locator('textarea').fill('Test description');
  await box.locator('button[type=submit]').click();
  await box.waitFor({ state: 'detached' });
  await see(support, 'Printer stopped (test)');
});

await step('every screen opens in both languages on desktop and phone, without sideways scrolling', async () => {
  const boss = await as('super_admin');
  const ids = await boss.evaluate(async (c) => {
    const d = await (await fetch(`/api/customers/${c}`)).json();
    const t = await (await fetch('/api/tickets')).json();
    const i = await (await fetch('/api/invoices')).json();
    const u = await (await fetch('/api/users')).json();
    return { visit: d.visits[0].id, crd: d.crds[0].id, quote: d.quotations[0].id, ticket: t[0].id, invoice: i[0].id, user: u[0].id };
  }, customer);
  const paths = ['/', '/customers', '/customers/new', `/customers/${customer}`, '/followups', '/approvals', '/notifications', `/visits/${ids.visit}`, `/crds/${ids.crd}`, `/quotations/${ids.quote}`, '/projects', project, '/tickets', `/tickets/${ids.ticket}`, '/invoices', `/invoices/${ids.invoice}`, '/reports', '/process', '/employees', `/employees/${ids.user}`, '/roles', '/audit'];
  for (const [label, viewport] of [['desktop', DESKTOP], ['phone', PHONE]]) {
    await boss.setViewportSize(viewport);
    for (const lang of ['en', 'bn']) {
      await go(boss, '/');
      await boss.click(`[data-testid=lang-${lang}]`);
      for (const path of paths) {
        await go(boss, path);
        await boss.waitForLoadState('networkidle');
        const wide = await boss.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (wide > 1) problems.push(`${label}/${lang} ${path}: ${wide}px sideways overflow`);
        const box = await boss.locator('.toggles').boundingBox();
        if (viewport.width - (box.x + box.width) > 40 || box.y > 40) problems.push(`${label}/${lang} ${path}: toggle not at top right`);
        if (await boss.locator('main .alert.bad').count()) problems.push(`${label}/${lang} ${path}: error shown: ${await boss.locator('main .alert.bad').first().innerText()}`);
        if (['/', `/customers/${customer}`, project, '/process'].includes(path)) await boss.screenshot({ path: `${SHOTS}/${path === '/' ? 'dashboard' : path.split('/')[1]}-${lang}-${label}.png` });
      }
    }
  }
  await boss.setViewportSize(DESKTOP);
  await boss.click('[data-testid=lang-en]');
  await boss.click('.toggles .icon');
  await go(boss, project);
  await boss.screenshot({ path: `${SHOTS}/project-dark-desktop.png` });
});

await step('the dashboard range buttons and report downloads work', async () => {
  const boss = await as('super_admin');
  await go(boss, '/');
  await button(boss, 'All time').click();
  await boss.locator('[data-testid=stat-delivered] b').waitFor();
  await go(boss, '/reports');
  await boss.locator('tbody tr').first().waitFor();
  for (const name of ['⬇ CSV', '⬇ Excel', '⬇ PDF']) {
    const [download] = await Promise.all([boss.waitForEvent('download'), button(boss, name).click()]);
    await download.saveAs(`${SHOTS}/report.${download.suggestedFilename().split('.').pop()}`);
  }
});

await browser.close();
if (problems.length) { console.log('\nProblems:\n' + [...new Set(problems)].join('\n')); process.exit(1); }
console.log(`\n${passed.length} browser checks passed.`);
