/** Online payments from "Pay now" to the confirmation messages, against local stand-ins for PhonePe, Meta and SMTP. */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, makeUser, ok, PASSWORD, resetDatabase, session, type Session } from './helpers';
import { fakeFetch, mailText, meta, phonepe, smtpServer } from './support/fakes';
import { col, count, find, insert, one, pool, update } from '../server/db';
import { hashPassword } from '../server/auth';
import { processOutbox } from '../server/comms';
import { reconcilePayments, settleOrder } from '../server/payments';
import { config } from '../server/config';

let boss: Session, finance: Session, admin: Session, sales: Session, smtp: Awaited<ReturnType<typeof smtpServer>>;
let productId = 0;
const PRICE = 11800;
const CALLBACK = createHash('sha256').update('hookuser:hookpass').digest('hex');
const ENV = { PHONEPE_CLIENT_ID: 'TEST_ID', PHONEPE_CLIENT_SECRET: 'test-secret-value', PHONEPE_CLIENT_VERSION: '1', PHONEPE_ENV: 'sandbox', PHONEPE_CALLBACK_USERNAME: 'hookuser', PHONEPE_CALLBACK_PASSWORD: 'hookpass',
  WHATSAPP_TOKEN: 'test-wa-token', WHATSAPP_PHONE_NUMBER_ID: '123456', WHATSAPP_APP_SECRET: 'wa-secret', WHATSAPP_VERIFY_TOKEN: 'verify-me', SMTP_HOST: '127.0.0.1', SMTP_FROM: 'eZentix <zen@example.test>', COMMS_TEST_MODE: 'false', CHECKOUT_LIMIT: '1000', ORDER_VIEW_LIMIT: '1000' };

const pub = (method: 'get' | 'post', path: string, body?: object) => { const r = request(app)[method]('/api' + path).set('x-requested-with', 'ezentix'); return body ? r.send(body) : r; };
const form = (extra: object = {}) => ({ product_id: productId, expected_price: PRICE, name: 'Anita Roy', email: `buyer-${randomUUID().slice(0, 8)}@example.test`, phone: '9876500001', whatsapp_consent: true, language: 'en', idempotency_key: randomUUID(), ...extra });
async function buy(extra: object = {}) {
  const r = ok(await pub('post', '/shop/orders', form(extra))).body;
  const o = (await one('orders', { access_token: r.token }))!;
  return { token: r.token as string, id: o.id as number, order: o, gateway: phonepe.orders.get(o.merchant_order_id)! };
}
const hook = (body: object, auth = CALLBACK) => request(app).post('/webhooks/phonepe').set('authorization', auth).send(body);
const completed = (o: any) => ({ event: 'checkout.order.completed', payload: { merchantOrderId: o.merchant_order_id, orderId: o.phonepe_order_id, state: 'COMPLETED', amount: o.amount_paise } });
const messages = (id: number) => find('comm_outbox', { order_id: id }, { sort: { id: 1 } });
const status = async (id: number, channel: string) => (await one('comm_outbox', { order_id: id, channel }))?.status;
/** Nothing that says "your purchase succeeded" exists for this order. */
async function nothingConfirmed(id: number) {
  expect(await messages(id)).toHaveLength(0);
  expect(await count('payments', { order_id: id })).toBe(0);
  expect(await count('comm_events', { key: `purchase:${id}` })).toBe(0);
  expect(await count('customers', { source_order_id: id })).toBe(0);
}
/** Sends what is due and waits for the app's own background sending too, so a check never looks at a half-sent message. */
async function deliver() {
  await processOutbox(50);
  await vi.waitFor(async () => expect(await count('comm_outbox', { status: { $in: ['pending', 'processing'] } })).toBe(0), { timeout: 5000 });
}
async function paidOrder(extra: object = {}) {
  const b = await buy(extra);
  b.gateway.state = 'COMPLETED';
  await settleOrder(b.id); await deliver();
  return { ...b, order: (await one('orders', { id: b.id }))! };
}

beforeAll(async () => {
  smtp = await smtpServer();
  Object.assign(process.env, ENV, { SMTP_PORT: String(smtp.port) });
  await resetDatabase();
  for (const r of ['super_admin', 'finance', 'admin', 'sales']) await makeUser(r);
  [boss, finance, admin, sales] = await Promise.all(['super_admin', 'finance', 'admin', 'sales'].map((r) => session(`${r}@example.test`)));
  productId = ok(await admin.post('/products', { name_en: 'Zen OS Setup', name_bn: 'Zen OS সেটআপ', price: PRICE, gst_rate: 18, kind: 'service' })).body.id;
});
beforeEach(() => { phonepe.reset(); meta.reset(); smtp.mails.length = 0; smtp.state.mode = 'ok'; vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); Object.assign(process.env, ENV); });
afterAll(async () => { for (const k of [...Object.keys(ENV), 'SMTP_PORT']) delete process.env[k]; await smtp.close(); await pool.end(); });

describe('products and prices', () => {
  it('shows active products with GST included, and hides inactive and deleted ones', async () => {
    const id = ok(await admin.post('/products', { name_en: 'Temporary', price: 500, gst_rate: 5 })).body.id;
    const list = async () => ok(await pub('get', '/shop/products')).body.products;
    expect((await list()).find((p: any) => p.id === productId)).toMatchObject({ price: PRICE, gst_rate: 18, taxable: 10000, gst: 1800 });
    ok(await admin.post(`/products/${id}/active`, { active: false }));
    expect((await list()).some((p: any) => p.id === id)).toBe(false);
    ok(await admin.post(`/products/${id}/active`, { active: true }));
    ok(await admin.put(`/products/${id}`, { name_en: 'Temporary 2', price: 600, gst_rate: 12 }));
    expect((await list()).find((p: any) => p.id === id)).toMatchObject({ price: 600, gst_rate: 12 });
    ok(await admin.agent.delete(`/api/products/${id}`).set('x-requested-with', 'ezentix'));
    expect((await list()).some((p: any) => p.id === id)).toBe(false);
    expect((await admin.put(`/products/${id}`, { name_en: 'x', price: 1 })).status).toBe(404);
  });
  it('lets only permitted staff change products, see transactions or refund', async () => {
    expect((await sales.post('/products', { name_en: 'No', price: 1 })).status).toBe(403);
    expect((await sales.get('/payments/orders')).status).toBe(403);
    expect((await sales.get('/payments/analytics')).status).toBe(403);
    expect((await sales.get('/payments/export')).status).toBe(403);
    expect((await admin.post('/payments/orders/1/refund', { amount: 1, reason: 'x', idempotency_key: randomUUID() })).status).toBe(403);
    expect((await pub('get', '/payments/orders')).status).toBe(401);
    expect((await admin.post('/products', { name_en: 'Bad', price: -5 })).status).toBe(422);
  });
  it('refuses a changed price and ignores any amount sent by the browser', async () => {
    expect((await pub('post', '/shop/orders', form({ expected_price: 1 }))).status).toBe(409);
    const b = await buy({ amount: 1, price: 1 });
    expect(b.gateway.amount).toBe(PRICE * 100);
  });
});

describe('1, 7, 9. successful payment', () => {
  it('confirms with PhonePe, creates the customer and payment, and sends one email and one WhatsApp', async () => {
    const b = await buy({ email: 'anita@example.test' });
    expect(b.order).toMatchObject({ status: 'pending', amount_paise: PRICE * 100, customer_id: null });
    expect(b.gateway.redirectUrl).toBe(`${config.publicUrl}/customer/payment/${b.token}`);
    expect(await count('customers', { email: 'anita@example.test' })).toBe(0); // no record before payment
    b.gateway.state = 'COMPLETED';
    const view = ok(await pub('get', `/shop/orders/${b.token}`)).body;
    expect(view).toMatchObject({ status: 'paid', amount: PRICE, transaction_id: b.gateway.transactionId, number: b.order.number });
    await deliver();
    const o = (await one('orders', { id: b.id }))!, c = (await one('customers', { id: o.customer_id }))!;
    expect(c).toMatchObject({ owner_name: 'Anita Roy', is_customer: true, source_order_id: b.id });
    expect(await one('payments', { order_id: b.id })).toMatchObject({ amount: PRICE, customer_id: c.id, verification: 'phonepe_verified', reference: b.gateway.transactionId });
    expect((await messages(b.id)).map((m) => [m.channel, m.status]).sort()).toEqual([['email', 'sent'], ['whatsapp', 'sent']]);
    const mail = mailText(smtp.mails[0]);
    for (const x of ['Anita Roy', 'Zen OS Setup', o.number, '₹11,800', b.gateway.transactionId, 'SUCCESS']) expect(mail).toContain(x);
    expect(smtp.mails).toHaveLength(1);
    expect(meta.sent).toHaveLength(1);
    expect(meta.sent[0]).toMatchObject({ to: '919876500001', template: { name: 'purchase_confirmed', language: { code: 'en' } } });
    expect(meta.sent[0].template.components[0].parameters.map((p: any) => p.text).slice(0, 5)).toEqual(['Anita Roy', 'Zen OS Setup', '₹11,800', o.number, b.gateway.transactionId]);
    expect(ok(await pub('get', `/shop/orders/${b.token}`)).body.notifications).toEqual({ email: 'sent', whatsapp: 'sent' });
  });
  it('uses Bengali when the buyer chose it', async () => {
    const b = await paidOrder({ language: 'bn' });
    expect(meta.sent[0].template.language.code).toBe('bn');
    expect(meta.sent[0].template.components[0].parameters[1].text).toBe('Zen OS সেটআপ');
    expect((await one('comm_outbox', { order_id: b.id, channel: 'email' }))!.subject).toContain('অভিনন্দন');
  });
  it('never links an order to an existing customer by email or phone; staff are told instead', async () => {
    const old = await insert('customers', { business_name: 'Old', restaurant_name: 'Old', phone: '9876500777', phone_norm: '9876500777', email: 'old@example.test', city: 'X' });
    const b = await paidOrder({ phone: '9876500777', email: 'old@example.test' });
    expect(b.order.customer_id).not.toBe(old.id);
    expect(ok(await finance.get(`/payments/orders/${b.id}`)).body.matches.map((m: any) => m.id)).toContain(old.id);
  });
  it('the result page hides contact details and secrets, and unknown links find nothing', async () => {
    const b = await paidOrder({ email: 'private@example.test' });
    const text = JSON.stringify(ok(await pub('get', `/shop/orders/${b.token}`)).body);
    expect(text).not.toMatch(/private@example|9876500001|merchant_order_id|access_token/);
    expect((await pub('get', `/shop/orders/${b.order.number}`)).status).toBe(404);
    const staff = JSON.stringify(ok(await finance.get(`/payments/orders/${b.id}`)).body);
    expect(staff).not.toContain(b.token);
  });
});

describe('2, 3, 4. failed, pending and abandoned payments', () => {
  it('a failed payment sends nothing and records no payment', async () => {
    const b = await buy(); b.gateway.state = 'FAILED';
    expect(ok(await pub('get', `/shop/orders/${b.token}`)).body).toMatchObject({ status: 'failed', transaction_id: null, notifications: null });
    await nothingConfirmed(b.id);
  });
  it('a pending payment stays pending, is rechecked in the background, and is confirmed only when PhonePe says so', async () => {
    const b = await buy();
    expect(ok(await pub('get', `/shop/orders/${b.token}`)).body.status).toBe('pending');
    await nothingConfirmed(b.id);
    b.gateway.state = 'COMPLETED';
    await update('orders', b.id, { next_check_at: new Date(0) });
    await reconcilePayments(); // the customer never came back and no webhook arrived
    expect((await one('orders', { id: b.id }))!.status).toBe('paid');
    expect(await messages(b.id)).toHaveLength(2);
  });
  it('a closed checkout becomes "not completed", and a late success is still accepted', async () => {
    const b = await buy();
    await update('orders', b.id, { expires_at: new Date(Date.now() - 2 * 3600_000), next_check_at: new Date(0) });
    await reconcilePayments();
    expect((await one('orders', { id: b.id }))!.status).toBe('expired');
    await nothingConfirmed(b.id);
    b.gateway.state = 'COMPLETED';
    expect((await hook(completed(b.order))).status).toBe(200);
    expect((await one('orders', { id: b.id }))!.status).toBe('paid');
  });
  it('does not mark anything paid while PhonePe cannot be reached', async () => {
    const b = await buy(); b.gateway.state = 'COMPLETED'; phonepe.network = 'down';
    expect(ok(await pub('get', `/shop/orders/${b.token}`)).body.status).toBe('pending');
    await nothingConfirmed(b.id);
  });
  it('sends an amount mismatch to review instead of confirming it', async () => {
    const b = await buy(); b.gateway.state = 'COMPLETED'; phonepe.reportAmount = 100;
    expect(ok(await pub('get', `/shop/orders/${b.token}`)).body.status).toBe('review');
    await nothingConfirmed(b.id);
  });
  it('tells the buyer they were not charged when the checkout cannot be opened', async () => {
    phonepe.network = 'down';
    expect((await pub('post', '/shop/orders', form())).status).toBe(502);
  });
});

describe('5, 6. webhook', () => {
  it('refuses a missing or wrong Authorization header', async () => {
    const b = await buy(); b.gateway.state = 'COMPLETED';
    expect((await hook(completed(b.order), 'f'.repeat(64))).status).toBe(401);
    expect((await hook(completed(b.order), '')).status).toBe(401);
    await nothingConfirmed(b.id);
  });
  it('does not believe the body: a "completed" event for an unpaid order changes nothing', async () => {
    const b = await buy();
    expect((await hook(completed(b.order))).status).toBe(200);
    expect((await one('orders', { id: b.id }))!.status).toBe('pending');
    await nothingConfirmed(b.id);
  });
  it('handles duplicate and simultaneous webhooks, page visits and checks exactly once', async () => {
    const b = await buy({ email: 'once@example.test' }); b.gateway.state = 'COMPLETED';
    const same = completed(b.order), other = { ...same, event: 'CHECKOUT_ORDER_COMPLETED' };
    await Promise.all([hook(same), hook(same), hook(other), pub('get', `/shop/orders/${b.token}`), pub('get', `/shop/orders/${b.token}`), settleOrder(b.id), settleOrder(b.id)]);
    expect((await hook(same)).body.duplicate).toBe(true);
    await Promise.all([processOutbox(50), processOutbox(50), processOutbox(50)]);
    expect(await count('payments', { order_id: b.id })).toBe(1);
    expect(await count('customers', { source_order_id: b.id })).toBe(1);
    expect(await messages(b.id)).toHaveLength(2);
    await vi.waitFor(async () => expect((await messages(b.id)).map((m) => m.status)).toEqual(['sent', 'sent']));
    expect(smtp.mails).toHaveLength(1); expect(meta.sent).toHaveLength(1);
  });
  it('also answers under /api, for sites reached through Vercel, and accepts unknown orders quietly', async () => {
    const r = await request(app).post('/api/webhooks/phonepe').set('authorization', CALLBACK).send({ event: 'checkout.order.completed', payload: { merchantOrderId: 'nope', state: 'COMPLETED' } });
    expect(r.status).toBe(200);
  });
  it('finishes the work after an interruption without repeating any step', async () => {
    const b = await buy(); b.gateway.state = 'COMPLETED';
    await settleOrder(b.id); await deliver();
    await (await col('orders')).updateOne({ id: b.id }, { $set: { fulfilled_at: null, lease_until: new Date(0), next_check_at: new Date(0) } }); // as if the server stopped before the last step
    await (await col('comm_events')).updateOne({ key: `purchase:${b.id}` }, { $set: { done: false } });
    await reconcilePayments(); await deliver();
    expect((await one('orders', { id: b.id }))!.fulfilled_at).toBeTruthy();
    expect([await count('payments', { order_id: b.id }), (await messages(b.id)).length, smtp.mails.length, meta.sent.length]).toEqual([1, 2, 1, 1]);
  });
});

describe('8, 10, 11, 12. message failures, retries and duplicates', () => {
  it('retries a temporary WhatsApp failure and lets staff retry from the log', async () => {
    meta.mode = 'error';
    const b = await paidOrder();
    const m = (await one('comm_outbox', { order_id: b.id, channel: 'whatsapp' }))!;
    expect(m).toMatchObject({ status: 'retry', last_error: 'Temporary provider problem' });
    expect(await status(b.id, 'email')).toBe('sent'); // one channel failing never stops the other
    meta.mode = 'ok';
    expect(ok(await boss.post(`/comms/outbox/${m.id}/retry`)).body.status).toBe('sent');
    expect((await boss.post(`/comms/outbox/${m.id}/retry`)).status).toBe(422); // a sent message cannot be sent again
    expect(meta.sent).toHaveLength(1);
  });
  it('retries a temporary email failure', async () => {
    smtp.state.mode = 'busy';
    const b = await paidOrder();
    expect(await status(b.id, 'email')).toBe('retry');
    smtp.state.mode = 'ok';
    await (await col('comm_outbox')).updateOne({ order_id: b.id, channel: 'email' }, { $set: { next_attempt_at: new Date(0) } });
    await deliver();
    expect(await status(b.id, 'email')).toBe('sent');
    expect(smtp.mails).toHaveLength(1);
  });
  it('does not resend by itself when the provider’s answer was lost or the server stopped while sending', async () => {
    meta.mode = 'timeout';
    const b = await paidOrder();
    const m = (await one('comm_outbox', { order_id: b.id, channel: 'whatsapp' }))!;
    expect(m.status).toBe('failed'); expect(m.last_error).toContain('may have been delivered');
    await (await col('comm_outbox')).updateOne({ id: m.id }, { $set: { status: 'processing', claimed_at: new Date(Date.now() - 3600_000) } });
    meta.mode = 'ok'; await processOutbox(50);
    expect(await status(b.id, 'whatsapp')).toBe('failed');
    expect(meta.sent).toHaveLength(0);
  });
  it('sends one order once even if "Pay now" is pressed twice', async () => {
    const f = form();
    const [a, c] = await Promise.all([pub('post', '/shop/orders', f), pub('post', '/shop/orders', f)]);
    expect(a.body.token).toBe(c.body.token);
    expect(await count('orders', { idempotency_key: f.idempotency_key })).toBe(1);
    expect(phonepe.orders.size).toBe(1);
  });
  it('staff cannot send a purchase confirmation by hand', async () => {
    const b = await paidOrder();
    expect((await boss.post(`/customers/${b.order.customer_id}/comms/send`, { event: 'purchase_confirmed' })).status).toBe(422);
  });
});

describe('WhatsApp delivery receipts', () => {
  const receipt = (id: string, st: string, key = 'wa-secret') => {
    const raw = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id, status: st, timestamp: '1766100000' }] } }] }] });
    return request(app).post('/webhooks/whatsapp').set('content-type', 'application/json').set('x-hub-signature-256', 'sha256=' + createHmac('sha256', key).update(raw).digest('hex')).send(raw);
  };
  it('moves forward only, keeps "read" separate, and refuses a bad signature', async () => {
    const b = await paidOrder(), id = (await one('comm_outbox', { order_id: b.id, channel: 'whatsapp' }))!.provider_id;
    expect((await receipt(id, 'read', 'wrong')).status).toBe(401);
    await receipt(id, 'delivered'); expect(await status(b.id, 'whatsapp')).toBe('delivered');
    await receipt(id, 'sent'); expect(await status(b.id, 'whatsapp')).toBe('delivered');
    await receipt(id, 'read'); expect(await status(b.id, 'whatsapp')).toBe('read');
    await receipt(id, 'delivered'); await receipt(id, 'failed'); expect(await status(b.id, 'whatsapp')).toBe('read');
  });
  it('applies a receipt that arrived before the message id was saved', async () => {
    await receipt(`wamid.FAKE${meta.n + 1}`, 'delivered');
    const b = await paidOrder();
    expect(await status(b.id, 'whatsapp')).toBe('delivered');
  });
  it('answers Meta’s verification only with the right token', async () => {
    const q = (t: string) => request(app).get(`/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=42`);
    expect((await q('verify-me')).text).toBe('42');
    expect((await q('wrong')).status).toBe(403);
  });
  it('sends hello_world without variables and puts the customer’s name first in general templates', async () => {
    Object.assign(process.env, { COMMS_TEST_RECIPIENTS: '919876500009' });
    ok(await boss.post('/comms/test', { channel: 'whatsapp', to: '919876500009' }));
    expect(meta.sent[0].template).toEqual({ name: 'hello_world', language: { code: 'en_US' } });
    delete process.env.COMMS_TEST_RECIPIENTS;
    const b = await paidOrder(); meta.sent.length = 0;
    ok(await boss.post(`/customers/${b.order.customer_id}/comms/send`, { event: 'project_started' }));
    expect(meta.sent[0].template.components[0].parameters[0].text).toBe('Anita Roy');
  });
});

describe('13, 14. missing contact details, consent and switched-off providers', () => {
  it('asks for name, email and a valid WhatsApp number before payment', async () => {
    const r = await pub('post', '/shop/orders', form({ name: '', email: 'nope', phone: '123' }));
    expect(r.status).toBe(422);
    expect(r.body.details).toEqual({ name: 'required', email: 'invalid', phone: 'invalid' });
  });
  it('without WhatsApp consent only the email goes out', async () => {
    const b = await paidOrder({ whatsapp_consent: false });
    expect(await one('comm_outbox', { order_id: b.id, channel: 'whatsapp' })).toMatchObject({ status: 'skipped', skip_code: 'no_consent' });
    expect(await status(b.id, 'email')).toBe('sent');
    expect(meta.sent).toHaveLength(0);
  });
  it('records a missing contact instead of failing the order', async () => {
    const b = await buy();
    await update('orders', b.id, { buyer: { name: 'No Contact', email: '', phone: '' } });
    b.gateway.state = 'COMPLETED'; await settleOrder(b.id);
    expect((await messages(b.id)).map((m) => m.skip_code)).toEqual(['no_contact', 'no_contact']);
    expect((await one('orders', { id: b.id }))!.fulfilled_at).toBeTruthy();
  });
  it('respects the WhatsApp, email and payment switches, and can send a skipped message later', async () => {
    ok(await boss.put('/payments/settings', { whatsapp_enabled: false, email_enabled: false }));
    const b = await paidOrder();
    expect((await messages(b.id)).map((m) => m.skip_code)).toEqual(['disabled', 'disabled']);
    expect(smtp.mails.length + meta.sent.length).toBe(0);
    ok(await boss.put('/payments/settings', { whatsapp_enabled: true, email_enabled: true }));
    const m = (await one('comm_outbox', { order_id: b.id, channel: 'email' }))!;
    expect(ok(await boss.post(`/comms/outbox/${m.id}/retry`)).body.status).toBe('sent');
    ok(await finance.put('/payments/settings', { payments_enabled: false }));
    expect((await pub('post', '/shop/orders', form())).status).toBe(503);
    ok(await finance.put('/payments/settings', { payments_enabled: true }));
    expect((await finance.put('/payments/settings', { email_enabled: false })).status).toBe(422); // not finance's switch
  });
  it('offers no checkout without credentials, or live payments without a public https address', async () => {
    process.env.PHONEPE_CLIENT_SECRET = '';
    expect(ok(await pub('get', '/shop/products')).body.available).toBe(false);
    expect((await pub('post', '/shop/orders', form())).status).toBe(503);
    Object.assign(process.env, ENV, { PHONEPE_ENV: 'production' });
    expect(ok(await pub('get', '/shop/products')).body.available).toBe(false);
  });
});

describe('invoices of signed-in customers', () => {
  let customer: any, other: any, invoice: any;
  const login = async (email: string) => {
    const agent = request.agent(app);
    const send = (m: 'get' | 'post', p: string, b?: object) => { const r = agent[m]('/api' + p).set('x-requested-with', 'ezentix'); return b ? r.send(b) : r; };
    ok(await send('post', '/c/auth/login', { email, password: PASSWORD }));
    return send;
  };
  beforeAll(async () => {
    for (const tag of ['a', 'b']) {
      const c = await insert('customers', { business_name: `Biz ${tag}`, restaurant_name: `Biz ${tag}`, phone: '9876511111', phone_norm: '9876511111', email: `${tag}@biz.test`, is_customer: true, status: 'won', city: 'X' });
      await insert('customer_accounts', { customer_id: c.id, email: `${tag}@biz.test`, name: `Owner ${tag}`, phone: '9876511111', role: 'owner', language: 'en', password_hash: await hashPassword(PASSWORD), active: true });
      if (tag === 'a') customer = c; else other = c;
    }
  });
  beforeEach(async () => { invoice = await insert('invoices', { number: `INV-T-${randomUUID().slice(0, 6)}`, customer_id: customer.id, items: [], total: 5000, status: 'issued', invoice_date: '2026-01-01', due_date: '2099-01-01' }); });

  it('pays the outstanding amount once; another customer cannot open it', async () => {
    const a = await login('a@biz.test'), b = await login('b@biz.test');
    expect((await b('post', `/c/invoices/${invoice.id}/pay`, {})).status).toBe(404);
    const p = ok(await a('post', `/c/invoices/${invoice.id}/pay`, {})).body;
    expect(ok(await a('post', `/c/invoices/${invoice.id}/pay`, {})).body.token).toBe(p.token); // same open payment again
    const o = (await one('orders', { access_token: p.token }))!;
    expect(o).toMatchObject({ amount: 5000, customer_id: customer.id, kind: 'invoice' });
    phonepe.orders.get(o.merchant_order_id)!.state = 'COMPLETED';
    expect((await hook(completed(o))).status).toBe(200);
    const bill = ok(await a('get', '/c/billing')).body;
    expect(bill.invoices.find((i: any) => i.id === invoice.id)).toMatchObject({ payment_status: 'paid', outstanding: 0 });
    expect((await a('post', `/c/invoices/${invoice.id}/pay`, {})).status).toBe(409);
    expect(ok(await b('get', '/c/billing')).body.receipts).toHaveLength(0);
    expect(other.id).not.toBe(customer.id);
  });
  it('adds a signed-in customer’s shop order to their own account', async () => {
    const a = await login('a@biz.test');
    const r = ok(await a('post', '/shop/orders', form())).body;
    expect((await one('orders', { access_token: r.token }))!.customer_id).toBe(customer.id);
  });
  it('lets a failed invoice payment be tried again', async () => {
    const a = await login('a@biz.test');
    const first = ok(await a('post', `/c/invoices/${invoice.id}/pay`, {})).body, o = (await one('orders', { access_token: first.token }))!;
    phonepe.orders.get(o.merchant_order_id)!.state = 'FAILED'; await settleOrder(o.id);
    expect(ok(await a('post', `/c/invoices/${invoice.id}/pay`, {})).body.token).not.toBe(first.token);
  });
});

describe('refunds, search, analytics and export', () => {
  const refund = (id: number, amount: number, key = randomUUID()) => finance.post(`/payments/orders/${id}/refund`, { amount, reason: 'Test refund', idempotency_key: key });
  it('refunds in parts, never more than was paid, and never twice for one request', async () => {
    const b = await paidOrder(); phonepe.refundState = 'COMPLETED';
    const key = randomUUID();
    const [x, y] = await Promise.all([refund(b.id, 5000, key), refund(b.id, 5000, key)]);
    expect([x.status, y.status]).toEqual([200, 200]);
    expect(phonepe.refunds.size).toBe(1);
    expect(await one('orders', { id: b.id })).toMatchObject({ status: 'partially_refunded', refunded_paise: 500000 });
    const both = await Promise.all([refund(b.id, 6800), refund(b.id, 6800)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(await one('orders', { id: b.id })).toMatchObject({ status: 'refunded', refunded_paise: PRICE * 100 });
    expect((await find('payments', { customer_id: b.order.customer_id })).reduce((a, p) => a + p.amount, 0)).toBe(0);
  });
  it('waits for PhonePe on a pending refund and finishes it from the webhook', async () => {
    const b = await paidOrder();
    expect(ok(await refund(b.id, 100)).body.state).toBe('pending');
    const r = (await one('refunds', { order_id: b.id }))!;
    expect((await one('orders', { id: b.id }))!.status).toBe('paid');
    phonepe.refunds.get(r.merchant_refund_id)!.state = 'COMPLETED';
    await hook({ event: 'pg.refund.completed', payload: { merchantRefundId: r.merchant_refund_id, originalMerchantOrderId: b.order.merchant_order_id, state: 'COMPLETED' } });
    expect((await one('refunds', { id: r.id }))!.state).toBe('completed');
  });
  it('keeps the money reserved when the answer is lost, then asks instead of sending again', async () => {
    const b = await paidOrder(); await phonepeLost();
    expect(ok(await refund(b.id, PRICE)).body.state).toBe('pending');
    expect((await refund(b.id, 1)).status).toBe(422);
    phonepe.network = 'ok';
    const r = (await one('refunds', { order_id: b.id }))!;
    phonepe.refunds.get(r.merchant_refund_id)!.state = 'COMPLETED';
    await update('refunds', r.id, { next_check_at: new Date(0) }); await reconcilePayments();
    expect((await one('orders', { id: b.id }))!.status).toBe('refunded');
    expect(phonepe.calls.filter((c) => c === 'POST /payments/v2/refund')).toHaveLength(1);
  });
  const phonepeLost = async () => { phonepe.network = 'lost'; };
  it('a failed refund gives the amount back for another try, and an unpaid order cannot be refunded', async () => {
    const b = await paidOrder(); phonepe.refundState = 'FAILED';
    expect(ok(await refund(b.id, PRICE)).body.state).toBe('failed');
    phonepe.refundState = 'COMPLETED';
    expect(ok(await refund(b.id, PRICE)).body.state).toBe('completed');
    expect((await refund((await buy()).id, 10)).status).toBe(422);
  });
  it('finds transactions by name, email and order ID, counts them, and exports Excel safely', async () => {
    const b = await paidOrder({ name: '=HYPERLINK("http://x")', email: 'findme@example.test' });
    for (const q of ['findme@example.test', b.order.number, 'hyperlink']) expect(ok(await finance.get(`/payments/orders?search=${encodeURIComponent(q)}`)).body.rows.map((o: any) => o.id)).toContain(b.id);
    const a = ok(await finance.get('/payments/analytics?days=7')).body;
    expect(a.successful).toBe(await count('orders', { status: { $in: ['paid', 'refunded', 'partially_refunded'] } }));
    expect(a.failed).toBe(await count('orders', { status: 'failed' }));
    expect(a.email.sent).toBeGreaterThan(0);
    expect(a.email.delivery_rate).toBeNull(); // SMTP cannot prove delivery
    const x = await finance.agent.get('/api/payments/export?format=xlsx').buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body);
    const ws = wb.worksheets[0];
    expect(ws.rowCount).toBe((await count('orders')) + 1);
    const names = ws.getColumn(3).values.map(String);
    expect(names.some((n) => n.startsWith("'=HYPERLINK"))).toBe(true);
    expect(names.some((n) => n.startsWith('='))).toBe(false);
  });
});

describe('provider connections', () => {
  it('says "connected" only after a real check, and forgets it when the credentials change', async () => {
    const state = async (p: string) => ok(await boss.get('/comms/status')).body[p].state;
    expect(await state('phonepe')).toBe('untested');
    for (const p of ['phonepe', 'email', 'whatsapp']) { expect(ok(await boss.post(`/comms/providers/${p}/test`)).body.ok).toBe(true); expect(await state(p)).toBe('connected'); }
    process.env.PHONEPE_CLIENT_ID = 'ANOTHER';
    expect(await state('phonepe')).toBe('untested');
    phonepe.badCredentials = true;
    expect(ok(await boss.post('/comms/providers/phonepe/test')).body.ok).toBe(false);
    expect(await state('phonepe')).toBe('error');
    expect((await sales.post('/comms/providers/phonepe/test')).status).toBe(403);
  });
  it('never returns a secret', async () => {
    const all = JSON.stringify([ok(await boss.get('/comms/status')).body, ok(await boss.get('/payments/settings')).body, ok(await finance.get('/payments/orders')).body, ok(await pub('get', '/shop/products')).body]);
    for (const s of [ENV.PHONEPE_CLIENT_SECRET, ENV.PHONEPE_CALLBACK_PASSWORD, ENV.WHATSAPP_TOKEN, ENV.WHATSAPP_APP_SECRET, ENV.WHATSAPP_VERIFY_TOKEN]) expect(all).not.toContain(s);
  });
  it('previews templates in both languages with the text escaped', async () => {
    const p = ok(await boss.post('/comms/templates/purchase_confirmed/preview', { lang: 'bn' })).body;
    expect(p.subject).toContain('অভিনন্দন'); expect(p.whatsapp.text).toContain('Anita Roy');
    expect(ok(await boss.post('/comms/templates/purchase_confirmed/preview', { lang: 'en', body_en: '<script>x</script>' })).body.html).not.toContain('<script>');
  });
  it('limits how often one address can open a checkout', async () => {
    process.env.CHECKOUT_LIMIT = '1';
    expect((await pub('post', '/shop/orders', form())).status).toBe(429);
  });
});
