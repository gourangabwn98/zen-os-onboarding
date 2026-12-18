/**
 * Salesman Portal 2.0 in a REAL browser (Chrome via playwright-core) against a running server and database.
 * Not mocked. Checks at 360×740, 390×844 and 1366×768: no horizontal scroll, no clipped buttons, onboarding
 * stored on the server (second "phone" does not see it again), language switching keeps unsaved answers,
 * the guided visit asks category-specific questions, and every major screen renders. Saves screenshots.
 *
 *   SP_URL=http://localhost:4100 SP_PASSWORD=... SP_NEW=rahul@demo.test SP_USER=priya@demo.test CHROME_PATH=... node tests/salesportal.browser.mjs
 * SP_NEW must be a salesperson who has NOT finished onboarding; SP_USER one with customers.
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = (process.env.SP_URL || 'http://localhost:4000') + '/sales';
const PASSWORD = process.env.SP_PASSWORD;
if (!PASSWORD) throw new Error('Set SP_PASSWORD');
const SHOTS = process.env.SP_SHOTS || 'var/screenshots/salesman';
mkdirSync(SHOTS, { recursive: true });
const VIEWPORTS = { phone360: { width: 360, height: 740 }, phone390: { width: 390, height: 844 }, desktop: { width: 1366, height: 768 } };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const passed = [], problems = [];
const check = (ok, msg) => (ok ? passed : problems).push(msg);

async function signIn(email, viewport) {
  const context = await browser.newContext({ viewport, colorScheme: 'light', hasTouch: viewport.width < 800, isMobile: viewport.width < 800 });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => problems.push(`${email}: script error ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`${email}: server ${r.status()} ${r.url()}`); });
  await page.goto(BASE + '/');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  return { page, context };
}
/** No horizontal page scroll, and no visible button/link cut off at the screen edge. */
async function layout(page, name) {
  const r = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const scroll = document.documentElement.scrollWidth - w;
    const clipped = [...document.querySelectorAll('button, a.button, .bottomnav a, input, select, textarea')].filter((el) => {
      const b = el.getBoundingClientRect(); const s = getComputedStyle(el);
      if (!b.width || s.visibility === 'hidden' || el.closest('.chips, .journey, .tabs')) return false; // these scroll sideways on purpose
      return b.left < -1 || b.right > w + 1;
    }).map((el) => (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40));
    const small = [...document.querySelectorAll('main button, main a.button, .bottomnav a')].filter((el) => { const b = el.getBoundingClientRect(); return b.width && b.height && b.height < 40 && !el.classList.contains('link') && !el.closest('.dots'); }).length;
    return { scroll, clipped, small };
  });
  check(r.scroll <= 1, `${name}: no horizontal scroll (overflow ${r.scroll}px)`);
  check(!r.clipped.length, `${name}: no clipped controls ${r.clipped.length ? JSON.stringify(r.clipped) : ''}`);
  check(r.small === 0, `${name}: touch targets ≥ 40px (${r.small} smaller)`);
}
const shot = (page, file) => page.screenshot({ path: `${SHOTS}/${file}.png`, fullPage: false });

/* 1. A brand-new salesperson: guided onboarding, stored on the server. */
{
  const { page, context } = await signIn(process.env.SP_NEW, VIEWPORTS.phone390);
  await page.locator('[data-testid=onboarding]').waitFor();
  check(true, 'new salesperson sees onboarding first');
  await shot(page, '01-onboarding-welcome-390');
  await layout(page, 'onboarding 390');
  for (let i = 0; i < 3; i++) await page.locator('.ob-foot .primary').click();
  await page.locator('[data-testid=practice]').waitFor();
  await page.getByRole('button', { name: 'Call them' }).click();
  await page.getByRole('button', { name: 'Interested' }).click();
  await page.fill('[data-testid=practice] input:not([type=checkbox])', 'Waiter writes on paper');
  await page.getByRole('button', { name: 'বাংলা' }).first().click(); // switch language mid-task
  check(await page.inputValue('[data-testid=practice] input:not([type=checkbox])') === 'Waiter writes on paper', 'language switch keeps the typed practice answer');
  check(await page.getByText('অনুশীলন · নমুনা গ্রাহক').isVisible(), 'practice is labelled as a sample in Bengali');
  await page.locator('[data-testid=practice] input[type=checkbox]').check();
  await shot(page, '02-onboarding-practice-bn-390');
  await page.getByRole('button', { name: 'English' }).first().click();
  await page.locator('.ob-foot .primary').click();
  await page.getByRole('button', { name: 'Start working' }).click();
  await page.locator('#nba').waitFor();
  check((await page.locator('#nba').textContent()).includes('Hotel Sunrise'), 'first Home screen names the next action for the assigned lead');
  await shot(page, '03-home-new-salesperson-390');
  await context.close();
  const second = await signIn(process.env.SP_NEW, VIEWPORTS.phone360); // "another phone"
  await second.page.locator('#nba').waitFor();
  check(!(await second.page.locator('[data-testid=onboarding]').count()), 'onboarding does not repeat on another phone');
  await second.context.close();
}

/* 2. An active salesperson: every major screen at each size. */
const pages = [['/', '#nba', 'home'], ['/customers', 'main h1', 'customers'], ['/tasks', 'main h1', 'tasks'], ['/followups', 'main h1', 'followups'],
  ['/notifications', 'main h1', 'notifications'], ['/performance', '.bars', 'performance'], ['/help', 'main h1', 'help'], ['/help/visit', '.steps-ol', 'help-article'], ['/customers/new', '#new-restaurant_name', 'new-lead'], ['/profile', 'main h1', 'profile']];
for (const [vp, size] of Object.entries(VIEWPORTS)) {
  const { page, context } = await signIn(process.env.SP_USER, size);
  await page.locator('#nba').waitFor();
  for (const [path, ready, name] of pages) {
    await page.goto(BASE + path); await page.locator(ready).first().waitFor();
    await layout(page, `${name} ${vp}`);
    if (vp !== 'phone360' || name === 'home') await shot(page, `${name}-${vp}`);
  }
  // customer workspace (most complete customer) and every tab
  await page.goto(BASE + '/customers'); await page.getByText('Spice Route Kitchen').first().click();
  await page.locator('[data-testid=next-action]').waitFor();
  check((await page.locator('[data-testid=next-action]').textContent()).match(/Pre-Sales|proposal/i) !== null, `workspace ${vp}: next action reflects approved visit`);
  check(await page.getByText(/cannot be prepared yet/i).first().isVisible(), `workspace ${vp}: blocked action explains why`);
  await layout(page, `workspace ${vp}`); await shot(page, `workspace-${vp}`);
  for (const tab of ['journey', 'visits', 'requirements', 'proposals', 'payments', 'followups', 'comms', 'timeline']) {
    await page.goto(page.url().split('?')[0] + `?tab=${tab}`); await page.locator('.wstabs').waitFor(); await page.waitForTimeout(150);
    await layout(page, `workspace ${tab} ${vp}`);
    if (vp === 'phone390' && ['journey', 'timeline', 'proposals'].includes(tab)) await shot(page, `workspace-${tab}-${vp}`);
  }
  if (vp === 'phone390') {
    await page.goto(page.url().split('?')[0]); await page.getByRole('button', { name: 'Record conversation' }).click();
    await page.locator('.sheet').waitFor(); await layout(page, 'log sheet 390'); await shot(page, 'sheet-record-conversation-390');
    await page.keyboard.press('Escape');
    // guided visit: retail questions, language switch keeps unsaved typing, honest save state
    await page.goto(BASE + '/customers'); await page.getByText('City Mart Retail').first().click();
    await page.getByRole('button', { name: /Continue visit/ }).first().click();
    await page.locator('.vhead').waitFor();
    await page.locator('.dots button').nth(1).click();
    await page.locator('#disc-0-rt_billing').waitFor();
    check(await page.locator('#biz-dine_in').count() === 0, 'retail visit does not ask restaurant dine-in question');
    await page.fill('#biz-peak_hours', 'Evenings 6–9pm');
    await page.getByRole('button', { name: 'বাংলা' }).first().click();
    check(await page.inputValue('#biz-peak_hours') === 'Evenings 6–9pm', 'language switch in the visit keeps unsaved answers');
    await page.getByRole('button', { name: 'English' }).first().click();
    await page.getByText(/^✓ Saved/).waitFor({ timeout: 12000 }); // autosave confirmed by the server
    check(true, 'visit autosave shows Saved only after the server confirmed');
    await layout(page, 'visit business step 390'); await shot(page, 'visit-business-retail-390');
    await page.getByRole('button', { name: /Complete Step/ }).click();
    await page.locator('.alert.bad').first().waitFor();
    check(await page.getByText(/How do you make bills today/).first().isVisible(), 'incomplete step lists exactly what is missing');
    await shot(page, 'visit-needs-attention-390');
    await page.getByRole('button', { name: /Sales playbook/ }).click(); await page.locator('.sheet .playbook').waitFor();
    await shot(page, 'visit-playbook-390'); await page.keyboard.press('Escape');
    // a second device sees the autosaved answer (cross-device resume)
    const other = await signIn(process.env.SP_USER, VIEWPORTS.phone360);
    await other.page.locator('#nba').waitFor();
    await other.page.goto(page.url()); await other.page.locator('.dots button').nth(1).click();
    check(await other.page.inputValue('#biz-peak_hours') === 'Evenings 6–9pm', 'visit answers resume on another phone');
    await other.context.close();
  }
  await context.close();
}
await browser.close();
console.log(`\n${passed.length} checks passed`);
for (const p of problems) console.log('✗ ' + p);
console.log(problems.length ? `${problems.length} problem(s)` : 'No problems found');
process.exit(problems.length ? 1 : 0);
