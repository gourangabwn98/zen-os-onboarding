/**
 * Online orders, server-side verification and what happens after a verified payment.
 *
 *  - settleOrder() is the ONLY place an order becomes paid, and only after PhonePe's own status API says COMPLETED for
 *    our order id with exactly our amount. The customer's browser and the webhook body are never proof; they only start a check.
 *  - fulfil() runs after "paid" and can be repeated safely at any point (this MongoDB has no multi-document transactions):
 *    each step has a unique index or a conditional update behind it, and a short lease stops two copies running together.
 *  - An unfinished order is rechecked with growing gaps, and a "failed"/"expired" order can still become paid if PhonePe says so later.
 */
import { randomBytes } from 'node:crypto';
import { col, find, insert, istDay, one, update, updateWhere } from './db';
import { AppError, activity, bad, conflict, nextNumber, notFound, notify, settings, usersWithRole } from './lib';
import { config } from './config';
import { PhonePeError, createPayment, createRefund, orderStatus, phonepeEnv, phonepeProblem, refundStatus, type OrderStatus } from './phonepe';
import { emitOrThrow, prefsFor, processOutbox } from './comms';
import { round2 } from '../shared/core';
import { PAID_STATES, gstSplit } from '../shared/payments';

const EXPIRE_SECONDS = 20 * 60;
const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const normPhone = (p: unknown) => String(p ?? '').replace(/\D/g, '').slice(-10);
const financeTeam = () => usersWithRole('super_admin', 'finance');
const isDuplicate = (e: any) => e?.code === 11000;

/* ================= creating an order and its PhonePe checkout ================= */
export interface Buyer { name: string; email: string; phone: string; business?: string | null; account_id?: number | null }
export async function paymentsProblem(): Promise<string | null> {
  return (await settings()).payments_enabled ? phonepeProblem() : 'Online payments are switched off by an administrator';
}
const unavailable = () => new AppError(503, 'payments_unavailable', ['Online payment is not available right now. Please contact us.', 'এখন online payment চালু নেই। আমাদের সঙ্গে যোগাযোগ করুন।']);

/** Inserts the order and opens the PhonePe checkout. The amount always comes from our own records, never from the browser. */
async function openOrder(row: Record<string, unknown> & { amount: number; buyer: Buyer; title: string }) {
  if (await paymentsProblem()) throw unavailable();
  const amount_paise = Math.round(row.amount * 100);
  if (amount_paise < 100) throw bad('The smallest online payment is ₹1.', 'Online payment অন্তত ₹1 হতে হবে।');
  const now = Date.now();
  const order = await insert('orders', {
    ...row, amount_paise, currency: 'INR', env: phonepeEnv(), status: 'created', number: await nextNumber('ORD'),
    merchant_order_id: `EZX-${istDay(new Date())!.replace(/-/g, '')}-${randomBytes(9).toString('hex')}`, access_token: randomBytes(24).toString('base64url'),
    expires_at: new Date(now + EXPIRE_SECONDS * 1000), next_check_at: new Date(now + 60_000), last_checked_at: null, redirect_url: null,
  });
  try {
    const p = await createPayment({ merchantOrderId: order.merchant_order_id, amountPaise: amount_paise, redirectUrl: `${config.publicUrl}/customer/payment/${order.access_token}`, expireAfter: EXPIRE_SECONDS, message: `eZentix order ${order.number}`, reference: order.number });
    return (await updateWhere('orders', { id: order.id }, { status: 'pending', phonepe_order_id: p.orderId, redirect_url: p.redirectUrl, ...(Number(p.expireAt) > now ? { expires_at: new Date(Number(p.expireAt)) } : {}), updated_at: new Date() }))!;
  } catch (e) {
    // Nobody received a checkout address, so nothing can be paid on this order.
    await update('orders', order.id, { status: 'failed', error: (e as Error).message.slice(0, 300), open_key: null, next_check_at: null, updated_at: new Date() });
    console.error('PhonePe create payment failed', order.number, (e as Error).message);
    throw new AppError(502, 'gateway_error', ['The payment page could not be opened. You have not been charged. Please try again.', 'Payment page খোলা যায়নি। কোনো টাকা কাটা হয়নি। আবার চেষ্টা করুন।']);
  }
}

export async function createProductOrder(p: { product_id: number; buyer: Buyer; language: 'en' | 'bn'; whatsapp_consent: boolean; idempotency_key: string; expected_price: number; customer_id: number | null; ip?: string }) {
  const again = await one('orders', { idempotency_key: p.idempotency_key });
  if (again) return again;
  const product = await one('products', { id: p.product_id, active: true, deleted_at: null });
  if (!product) throw notFound();
  if (p.expected_price !== product.price) throw conflict('The price has changed. Please check it and try again.', 'দাম বদলেছে। দেখে আবার চেষ্টা করুন।', { reason: 'price', price: product.price });
  const { taxable, gst } = gstSplit(product.price, product.gst_rate);
  try {
    return await openOrder({
      kind: 'product', product_id: product.id, title: product.name_en, title_bn: product.name_bn, amount: product.price, gst_rate: product.gst_rate, taxable_amount: taxable, gst_amount: gst, hsn: product.hsn,
      buyer: p.buyer, language: p.language, whatsapp_consent: p.whatsapp_consent, consent_at: p.whatsapp_consent ? new Date() : null, customer_id: p.customer_id, idempotency_key: p.idempotency_key, ip: p.ip ?? null,
    });
  } catch (e) {
    const first = isDuplicate(e) ? await one('orders', { idempotency_key: p.idempotency_key }) : null; // the same form sent twice at once
    if (first) return first;
    throw e;
  }
}

/** Pay the outstanding amount of an issued invoice. Only one payment per invoice can be open at a time. */
export async function createInvoiceOrder(invoice: any, outstanding: number, buyer: Buyer, language: 'en' | 'bn', ip?: string) {
  const open_key = `invoice:${invoice.id}`;
  const busy = () => conflict('An earlier payment for this invoice is still being confirmed. Please wait a few minutes.', 'এই invoice-এর আগের payment এখনো নিশ্চিত হচ্ছে। কয়েক মিনিট অপেক্ষা করুন।');
  let open = await one('orders', { open_key });
  if (open) {
    if (open.redirect_url && +open.expires_at > Date.now() + 60_000 && open.amount === outstanding) return open;
    open = await settleOrder(open.id);
    if (PAID_STATES.includes(open.status)) throw conflict('This invoice has just been paid. Reload the page.', 'এই invoice-এর টাকা এইমাত্র দেওয়া হয়েছে। Page reload করুন।');
    if (open.open_key) throw busy();
  }
  const prefs = await prefsFor(invoice.customer_id);
  try {
    return await openOrder({ kind: 'invoice', invoice_id: invoice.id, customer_id: invoice.customer_id, title: `Invoice ${invoice.number}`, title_bn: null, amount: outstanding, buyer, language: prefs.language ?? language, whatsapp_consent: !!prefs.whatsapp_consent, open_key, ip: ip ?? null });
  } catch (e) { if (isDuplicate(e)) throw busy(); throw e; }
}

/* ================= verification ================= */
/** Seconds before the next recheck: quick at first, then slower, for about two days. */
const GAPS = [20, 30, 60, 60, 120, 300, 300, 600, 600, 1800, 3600, 10800, 21600, 43200, 86400];

/** Asks PhonePe for the truth about one order and records it. Safe to call from anywhere, any number of times. */
export async function settleOrder(id: number): Promise<any> {
  const o = await one('orders', { id });
  if (!o) throw notFound();
  if (PAID_STATES.includes(o.status)) return o.fulfilled_at ? o : fulfil(o.id);
  if (o.env !== phonepeEnv()) { await update('orders', id, { next_check_at: null }); return o; } // made with the other set of credentials
  const current = async () => (await one('orders', { id }))!;
  const seen = { last_checked_at: new Date(), updated_at: new Date() };
  const wait = GAPS[o.checks];
  const next = { next_check_at: wait ? new Date(Date.now() + wait * 1000) : null };
  let s: OrderStatus;
  try { s = await orderStatus(o.merchant_order_id); }
  catch (e) {
    const refused = e instanceof PhonePeError && (e.status === 400 || e.status === 404);
    if (refused && !o.redirect_url && Date.now() - +o.created_at > 120_000)
      await updateWhere('orders', { id, status: 'created' }, { ...seen, status: 'failed', open_key: null, error: 'The checkout was never opened', next_check_at: null });
    else await updateWhere('orders', { id, status: { $nin: PAID_STATES } }, { ...seen, ...next, check_error: (e as Error).message.slice(0, 300) }, { $inc: { checks: 1 } });
    return current();
  }
  const attempts = (s.paymentDetails ?? []).slice(0, 20).map((d) => ({ transaction_id: d.transactionId ?? null, method: d.paymentMode ?? null, state: d.state ?? null, amount_paise: d.amount ?? null, at: d.timestamp ? new Date(Number(d.timestamp)) : null, error: d.detailedErrorCode ?? d.errorCode ?? null }));
  if (s.state === 'COMPLETED') {
    if (Number(s.amount) !== o.amount_paise || (o.phonepe_order_id && s.orderId !== o.phonepe_order_id)) {
      await updateWhere('orders', { id, status: { $nin: PAID_STATES } }, { ...seen, status: 'review', attempts, next_check_at: null, error: `PhonePe reported a different amount or order (amount ${Number(s.amount) / 100})` });
      await notify(await financeTeam(), 'payment_review', [`Payment needs review: ${o.number}`, `Payment যাচাই দরকার: ${o.number}`], `/payments/${o.id}`, `review-${o.id}`);
      return current();
    }
    const good = attempts.find((a) => a.state === 'COMPLETED');
    await updateWhere('orders', { id, status: { $nin: PAID_STATES } }, { ...seen, status: 'paid', paid_at: good?.at ?? new Date(), transaction_id: good?.transaction_id ?? null, payment_method: good?.method ?? null, phonepe_order_id: s.orderId, attempts, open_key: null, error: null, check_error: null, next_check_at: new Date() });
    return fulfil(id);
  }
  if (s.state === 'FAILED') {
    await updateWhere('orders', { id, status: { $in: ['created', 'pending', 'expired', 'failed'] } }, { ...seen, status: 'failed', attempts, open_key: null, next_check_at: null, check_error: null, error: String(s.detailedErrorCode ?? s.errorCode ?? 'Payment failed').slice(0, 200) });
  } else {
    // Still pending well after the checkout closed: the customer left without paying. It stays open to a late confirmation.
    const left = Date.now() > +o.expires_at + 30 * 60_000;
    await updateWhere('orders', { id, status: { $in: ['created', 'pending', 'expired'] } }, { ...seen, ...next, attempts, check_error: null, status: left ? 'expired' : 'pending', ...(left ? { open_key: null } : {}) }, { $inc: { checks: 1 } });
  }
  return current();
}

/* ================= after a verified payment ================= */
async function customerOfOrder(o: any): Promise<number> {
  if (o.customer_id) return o.customer_id;
  const b = o.buyer as Buyer, norm = normPhone(b.phone);
  let c = await one('customers', { source_order_id: o.id });
  if (!c) {
    const name = b.business || b.name;
    try {
      c = await insert('customers', { business_name: name, restaurant_name: name, owner_name: b.name, contact_person: b.name, phone: b.phone, phone_norm: norm, email: b.email, city: null, lead_source: 'website', status: 'won', is_customer: true, converted_at: new Date(), assigned_to: null, created_by: null, notes: `Created from online order ${o.number}`, source_order_id: o.id });
      await activity(c.id, 'created', `Customer created from paid online order ${o.number}`, null);
    } catch (e) { if (!isDuplicate(e)) throw e; c = await one('customers', { source_order_id: o.id }); }
  }
  const id = c!.id as number;
  const consent = o.whatsapp_consent ? { whatsapp_consent: true, whatsapp_consent_at: o.consent_at, whatsapp_consent_by: `checkout:${o.number}` } : { whatsapp_consent: false };
  await (await col('comm_prefs')).updateOne({ customer_id: id }, { $setOnInsert: { customer_id: id, email_enabled: true, language: o.language, ...consent } }, { upsert: true });
  // Existing records with the same contact details are only pointed out to staff; the order is never attached to them automatically.
  const matches = (await find('customers', { id: { $ne: id }, $or: [{ phone_norm: norm }, { email: b.email }] }, { limit: 5, projection: { id: 1 } })).map((x) => x.id);
  await update('orders', o.id, { customer_id: id, possible_matches: matches });
  if (matches.length) await notify(await usersWithRole('super_admin', 'admin'), 'order_match', [`Order ${o.number}: the buyer may already be a customer. Please check.`, `Order ${o.number}: ক্রেতা হয়তো আগে থেকেই গ্রাহক। দেখুন।`], `/payments/${o.id}`, `match-${o.id}`);
  return id;
}

async function fulfil(id: number): Promise<any> {
  const o = await updateWhere('orders', { id, status: { $in: PAID_STATES }, fulfilled_at: null, $or: [{ lease_until: null }, { lease_until: { $lt: new Date() } }] }, { lease_until: new Date(Date.now() + 60_000) });
  if (!o) return (await one('orders', { id }))!; // finished already, or another copy is doing it now
  try {
    const customerId = await customerOfOrder(o);
    try {
      const p = await insert('payments', { invoice_id: o.invoice_id, order_id: o.id, customer_id: customerId, amount: o.amount, currency: 'INR', method: 'gateway', reference: o.transaction_id ?? o.phonepe_order_id, paid_on: istDay(o.paid_at), recorded_by: null, verification: 'phonepe_verified' });
      await activity(customerId, 'payment', `Online payment received: ${o.title} (${o.number})`, null);
      await insert('audit_logs', { user_id: null, customer_account_id: o.buyer?.account_id ?? null, action: 'payment.online', entity_type: 'order', entity_id: o.id, detail: { payment: p.id, amount: o.amount, transaction: o.transaction_id }, ip: null });
    } catch (e) { if (!isDuplicate(e)) throw e; } // recorded by an earlier run
    if (o.invoice_id) {
      const inv = await one('invoices', { id: o.invoice_id });
      const paid = round2((await find('payments', { invoice_id: o.invoice_id }, { projection: { amount: 1 } })).reduce((a, p) => a + Number(p.amount), 0));
      if (!inv || inv.status !== 'issued' || paid > inv.total) {
        await update('orders', o.id, { flag: 'overpaid' });
        await notify(await financeTeam(), 'payment_review', [`${o.title} was paid more than once or after it was closed. Check ${o.number}.`, `${o.title}-এ বেশি টাকা এসেছে। ${o.number} দেখুন।`], `/payments/${o.id}`, `overpaid-${o.id}`);
      }
    }
    await emitOrThrow('purchase_confirmed', customerId, {
      name: o.buyer.name, product: (o.language === 'bn' && o.title_bn) || o.title, reference: o.number, amount: inr(o.amount), transaction: o.transaction_id ?? o.phonepe_order_id,
      date: new Date(o.paid_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }), link: `/payment/${o.access_token}`,
    }, `purchase:${o.id}`, { order_id: o.id, to: { email: o.buyer.email, phone: o.buyer.phone, name: o.buyer.name, lang: o.language, whatsapp_consent: !!o.whatsapp_consent } });
    const c = await one('customers', { id: customerId }, { projection: { assigned_to: 1 } });
    await notify([c?.assigned_to, ...(await financeTeam())], 'payment_verified', [`Online payment received: ${o.title} (${o.number})`, `Online payment এসেছে: ${o.title} (${o.number})`], `/customers/${customerId}`, `paid-${o.id}`);
    const done = await updateWhere('orders', { id }, { fulfilled_at: new Date(), lease_until: null, next_check_at: null, updated_at: new Date() });
    processOutbox(10).catch((e) => console.error('outbox', (e as Error).message));
    return done;
  } catch (e) {
    console.error('order fulfilment will be retried', o.number, (e as Error).message);
    return updateWhere('orders', { id }, { lease_until: null, next_check_at: new Date(Date.now() + 60_000) });
  }
}

/* ================= refunds ================= */
export async function startRefund(orderId: number, amount: number, reason: string, key: string, userId: number) {
  const before = await one('refunds', { idempotency_key: key });
  if (before) return before;
  const paise = Math.round(amount * 100);
  if (paise < 100) throw bad('The smallest refund is ₹1.', 'Refund অন্তত ₹1 হতে হবে।');
  const o = await one('orders', { id: orderId });
  if (!o) throw notFound();
  if (o.env !== phonepeEnv()) throw conflict('This order was made with a different PhonePe environment.', 'এই order অন্য PhonePe environment-এ করা।');
  // Reserve the amount first, in one atomic step, so two refunds can never add up to more than was paid.
  const held = await updateWhere('orders', { id: orderId, status: { $in: ['paid', 'partially_refunded'] }, fulfilled_at: { $ne: null }, refund_reserved_paise: { $lte: o.amount_paise - paise } }, { updated_at: new Date() }, { $inc: { refund_reserved_paise: paise } });
  if (!held) throw bad('Only a paid order can be refunded, up to the amount not yet refunded.', 'শুধু পরিশোধিত order-এ, ফেরত না দেওয়া টাকা পর্যন্ত refund করা যায়।');
  let r: any;
  try { r = await insert('refunds', { order_id: o.id, order_number: o.number, customer_id: held.customer_id, invoice_id: o.invoice_id, amount: paise / 100, amount_paise: paise, reason, merchant_refund_id: `RFD-${randomBytes(12).toString('hex')}`, idempotency_key: key, created_by: userId, next_check_at: new Date(Date.now() + 60_000) }); }
  catch (e) {
    await releaseRefund(orderId, paise);
    const same = isDuplicate(e) ? await one('refunds', { idempotency_key: key }) : null;
    if (same) return same;
    throw e;
  }
  let a: { refundId: string; state: string };
  try { a = await createRefund({ merchantRefundId: r.merchant_refund_id, merchantOrderId: o.merchant_order_id, amountPaise: paise }); }
  catch (e) {
    // No clear answer: it may have been accepted, so keep the amount reserved and let the status check decide. Never send it twice.
    if (!(e instanceof PhonePeError) || e.unknownOutcome) return update('refunds', r.id, { error: 'Waiting for PhonePe to confirm this refund' });
    return applyRefund(r, 'FAILED', null, e.message);
  }
  return applyRefund(r, a.state, a.refundId, null);
}
const releaseRefund = (orderId: number, paise: number) => updateWhere('orders', { id: orderId }, { updated_at: new Date() }, { $inc: { refund_reserved_paise: -paise } });

/** Counted before and after a refund is marked completed, so a restart or two refunds finishing together cannot leave it wrong. */
async function refundTotals(orderId: number, finishing?: any) {
  const sum = (finishing?.amount_paise ?? 0) + (await find('refunds', { order_id: orderId, state: 'completed', id: { $ne: finishing?.id ?? 0 } })).reduce((a, x) => a + x.amount_paise, 0);
  const o = await one('orders', { id: orderId });
  await update('orders', orderId, { refunded_paise: sum, status: sum >= o.amount_paise ? 'refunded' : 'partially_refunded', updated_at: new Date() });
}
async function applyRefund(r: any, state: string, refundId: string | null, error: string | null): Promise<any> {
  if (state === 'COMPLETED') {
    // Every step can be repeated; the refund itself is marked completed last.
    try { await insert('payments', { invoice_id: r.invoice_id, refund_id: r.id, customer_id: r.customer_id, amount: -r.amount, currency: 'INR', method: 'gateway', reference: refundId ?? r.merchant_refund_id, paid_on: istDay(new Date()), recorded_by: r.created_by, verification: 'phonepe_refund' }); }
    catch (e) { if (!isDuplicate(e)) throw e; }
    await refundTotals(r.order_id, r);
    const done = await updateWhere('refunds', { id: r.id, state: 'pending' }, { state: 'completed', refund_id: refundId, error: null, next_check_at: null, updated_at: new Date() });
    await refundTotals(r.order_id);
    if (done) await activity(r.customer_id, 'payment', `Refund completed for ${r.order_number}`, null);
  } else if (state === 'FAILED') {
    const failed = await updateWhere('refunds', { id: r.id, state: 'pending' }, { state: 'failed', refund_id: refundId, error: (error ?? 'Refund failed').slice(0, 300), next_check_at: null, updated_at: new Date() });
    if (failed) {
      await releaseRefund(r.order_id, r.amount_paise);
      await notify(await financeTeam(), 'refund_failed', [`Refund failed for ${r.order_number}`, `${r.order_number}-এর refund ব্যর্থ`], `/payments/${r.order_id}`, `refund-failed-${r.id}`);
    }
  } else await update('refunds', r.id, { refund_id: refundId, updated_at: new Date() });
  return (await one('refunds', { id: r.id }))!;
}

export async function settleRefund(id: number): Promise<any> {
  const r = await one('refunds', { id });
  if (!r || r.state !== 'pending') return r;
  let error: string | null = null;
  try {
    const s = await refundStatus(r.merchant_refund_id);
    if (Number(s.amount) !== r.amount_paise) error = 'PhonePe reported a different refund amount';
    else if (s.state === 'COMPLETED' || s.state === 'FAILED') return applyRefund(r, s.state, s.refundId, s.detailedErrorCode ?? s.errorCode ?? null);
  } catch (e) {
    const unknownId = e instanceof PhonePeError && (e.status === 400 || e.status === 404);
    if (unknownId && !r.refund_id && r.checks >= 5) return applyRefund(r, 'FAILED', null, 'PhonePe never received this refund');
    error = (e as Error).message.slice(0, 300);
  }
  return updateWhere('refunds', { id, state: 'pending' }, { error, next_check_at: new Date(Date.now() + Math.min(6 * 3600, 60 * 2 ** r.checks) * 1000), updated_at: new Date() }, { $inc: { checks: 1 } });
}

/** Background job: unfinished orders, interrupted fulfilments and pending refunds. */
let running = false;
export async function reconcilePayments(limit = 20) {
  if (running) return;
  running = true;
  try {
    const due = { $ne: null, $lte: new Date() };
    // A payment that is already verified is finished even if PhonePe cannot be asked right now.
    for (const o of await find('orders', { status: { $in: PAID_STATES }, fulfilled_at: null, next_check_at: due }, { limit, projection: { id: 1 } })) await fulfil(o.id);
    if (phonepeProblem()) return;
    for (const o of await find('orders', { env: phonepeEnv(), status: { $nin: PAID_STATES }, next_check_at: due }, { sort: { next_check_at: 1 }, limit, projection: { id: 1 } })) await settleOrder(o.id).catch((e) => console.error('settle', o.id, (e as Error).message));
    for (const r of await find('refunds', { state: 'pending', next_check_at: due }, { sort: { next_check_at: 1 }, limit, projection: { id: 1 } })) await settleRefund(r.id).catch((e) => console.error('refund', r.id, (e as Error).message));
  } finally { running = false; }
}

/* ================= what the buyer sees ================= */
/** Result page data. Contact details are left out because the page opens with a link. */
export async function publicOrder(o: any) {
  const paid = PAID_STATES.includes(o.status);
  const msgs = paid ? await find('comm_outbox', { order_id: o.id }, { projection: { channel: 1, status: 1 } }) : [];
  const channel = (c: string) => {
    const s = msgs.find((m) => m.channel === c)?.status;
    if (!s) return o.fulfilled_at ? 'not_sent' : 'queued';
    return ['sent', 'delivered', 'read'].includes(s) ? s : ['failed', 'skipped'].includes(s) ? 'not_sent' : 'queued';
  };
  return {
    number: o.number, kind: o.kind, status: o.status === 'created' ? 'pending' : o.status, title: [o.title, o.title_bn || o.title], product_id: o.product_id, amount: o.amount, refunded: o.refunded_paise / 100, gst_rate: o.gst_rate ?? null, gst_amount: o.gst_amount ?? null,
    transaction_id: paid ? o.transaction_id ?? o.phonepe_order_id : null, method: paid ? o.payment_method : null, paid_at: o.paid_at, created_at: o.created_at, sandbox: o.env !== 'production',
    resume_url: o.status === 'pending' && o.redirect_url && +o.expires_at > Date.now() + 30_000 ? o.redirect_url : null,
    notifications: paid ? { email: channel('email'), whatsapp: channel('whatsapp') } : null,
  };
}
