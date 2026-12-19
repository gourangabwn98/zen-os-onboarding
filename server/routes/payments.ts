/** Admin Panel: products and prices, online transactions, refunds, analytics, Excel export and the on/off switches. */
import { Router } from 'express';
import { attach, col, count, find, insert, istStart, one, update, updateWhere } from '../db';
import { audit, bad, escapeRegex, h, idOf, need, notFound, num, optText, pick, saveSettings, settings, text, today, type AppSettings } from '../lib';
import { safeCell, toCsv, toXlsx, type Table } from '../export';
import { paymentsProblem, settleOrder, settleRefund, startRefund } from '../payments';
import { phonepeEnv } from '../phonepe';
import { isDate, labelOf, round2 } from '../../shared/core';
import { ORDER_STATUS, PAID_STATES, PRODUCT_KIND, gstSplit } from '../../shared/payments';

export const payments = Router();
const view = need('payments.view', 'payments.manage');
const manage = need('payments.manage');
const products = need('products.manage');

/* ================= products ================= */
const productBody = (b: any) => {
  const price = round2(num(b?.price, 'Price', { min: 1, max: 1e7 })), gst_rate = num(b?.gst_rate ?? 0, 'GST rate', { max: 100 });
  return { name_en: text(b?.name_en, 'Name (English)', 'নাম (English)', 150), name_bn: optText(b?.name_bn, 150), description_en: optText(b?.description_en, 1000), description_bn: optText(b?.description_bn, 1000), kind: pick(b?.kind ?? 'service', PRODUCT_KIND, 'type'), hsn: optText(b?.hsn, 20), price, gst_rate };
};
payments.get('/products', need('products.manage', 'payments.view'), h(async () => {
  const rows = await find('products', { deleted_at: null }, { sort: { id: -1 } });
  const sold = await (await col('orders')).aggregate([{ $match: { product_id: { $in: rows.map((p) => p.id) }, status: { $in: PAID_STATES }, env: phonepeEnv() } }, { $group: { _id: '$product_id', n: { $sum: 1 } } }]).toArray();
  return rows.map((p) => ({ ...p, ...gstSplit(p.price, p.gst_rate), sold: sold.find((s) => s._id === p.id)?.n ?? 0 }));
}));
payments.post('/products', products, h(async (req) => {
  const p = await insert('products', { ...productBody(req.body), active: req.body?.active !== false, created_by: req.user.id, updated_by: req.user.id });
  await audit(req, 'product.create', 'product', p.id, { name: p.name_en, price: p.price, gst_rate: p.gst_rate });
  return { id: p.id };
}));
async function productFor(id: unknown) {
  const p = await one('products', { id: idOf(id), deleted_at: null });
  if (!p) throw notFound();
  return p;
}
payments.put('/products/:id', products, h(async (req) => {
  const p = await productFor(req.params.id), next = productBody(req.body);
  await update('products', p.id, { ...next, updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'product.edit', 'product', p.id, { from: { name: p.name_en, price: p.price, gst_rate: p.gst_rate }, to: { name: next.name_en, price: next.price, gst_rate: next.gst_rate } });
  return { ok: true };
}));
payments.post('/products/:id/active', products, h(async (req) => {
  const p = await productFor(req.params.id), active = req.body?.active === true;
  await update('products', p.id, { active, updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'product.active', 'product', p.id, { active });
  return { ok: true };
}));
/** Deleted products disappear everywhere, but the row stays because past orders refer to it. */
payments.delete('/products/:id', products, h(async (req) => {
  const p = await productFor(req.params.id);
  await updateWhere('products', { id: p.id, deleted_at: null }, { active: false, deleted_at: new Date(), updated_by: req.user.id });
  await audit(req, 'product.delete', 'product', p.id, { name: p.name_en });
  return { ok: true };
}));

/* ================= transactions ================= */
function orderFilter(q: any) {
  const f: any = { env: phonepeEnv() };
  if (q.status) f.status = pick(q.status, ORDER_STATUS, 'status');
  if (q.kind === 'product' || q.kind === 'invoice') f.kind = q.kind;
  if (q.customer) f.customer_id = idOf(q.customer);
  const range: any = {};
  if (q.from) { if (!isDate(q.from)) throw bad('Check the dates.', 'তারিখ ঠিক করুন।'); range.$gte = istStart(String(q.from)); }
  if (q.to) { if (!isDate(q.to)) throw bad('Check the dates.', 'তারিখ ঠিক করুন।'); range.$lt = new Date(+istStart(String(q.to)) + 86400_000); }
  if (Object.keys(range).length) f.created_at = range;
  const s = optText(q.search, 100);
  if (s) { const rx = { $regex: escapeRegex(s), $options: 'i' }; f.$or = ['buyer.name', 'buyer.email', 'buyer.phone', 'buyer.business', 'number', 'transaction_id', 'phonepe_order_id', 'merchant_order_id', 'title'].map((k) => ({ [k]: rx })); }
  return f;
}
/** The secret link token and checkout address stay on the server. */
const safe = ({ access_token, redirect_url, idempotency_key, open_key, lease_until, ip, ...o }: any) => o;

payments.get('/payments/orders', view, h(async (req) => {
  const f = orderFilter(req.query), page = Math.floor(num(req.query.page ?? 1, 'page', { min: 1, max: 1e6 }));
  const rows = (await find('orders', f, { sort: { id: -1 }, skip: (page - 1) * 50, limit: 50 })).map(safe);
  const msgs = await find('comm_outbox', { order_id: { $in: rows.map((o) => o.id) } }, { projection: { order_id: 1, channel: 1, status: 1 } });
  return { rows: rows.map((o) => ({ ...o, messages: Object.fromEntries(msgs.filter((m) => m.order_id === o.id).map((m) => [m.channel, m.status])) })), total: await count('orders', f), page, pageSize: 50 };
}));
payments.get('/payments/orders/:id', view, h(async (req) => {
  const o = await one('orders', { id: idOf(req.params.id) });
  if (!o) throw notFound();
  return {
    ...safe(o),
    refunds: await attach(await find('refunds', { order_id: o.id }, { sort: { id: -1 } }), 'users', 'created_by', 'name', 'created_by_name'),
    messages: await find('comm_outbox', { order_id: o.id }, { sort: { id: 1 }, projection: { wa_params: 0, details: 0, link: 0 } }),
    webhooks: await find('webhook_events', { provider: 'phonepe', merchant_order_id: o.merchant_order_id }, { sort: { received_at: 1 }, projection: { event: 1, state: 1, received_at: 1, deliveries: 1 } }),
    matches: o.possible_matches?.length ? await find('customers', { id: { $in: o.possible_matches } }, { projection: { id: 1, restaurant_name: 1, city: 1 } }) : [],
  };
}));
/** Ask PhonePe again now. This can only record what PhonePe answers; there is no "mark as paid". */
payments.post('/payments/orders/:id/check', view, h(async (req) => {
  const o = await settleOrder(idOf(req.params.id));
  for (const r of await find('refunds', { order_id: o.id, state: 'pending' })) await settleRefund(r.id);
  await audit(req, 'payment.check', 'order', o.id, { status: o.status });
  return { ok: true, status: o.status, error: o.check_error ?? null };
}));
payments.post('/payments/orders/:id/refund', manage, h(async (req) => {
  const key = String(req.body?.idempotency_key ?? '');
  if (!/^[\w-]{16,80}$/.test(key)) throw bad('Reload the page and try again.', 'Page reload করে আবার চেষ্টা করুন।');
  const amount = round2(num(req.body?.amount, 'Amount', { min: 1 })), reason = text(req.body?.reason, 'Reason', 'কারণ', 300);
  const r = await startRefund(idOf(req.params.id), amount, reason, key, req.user.id);
  await audit(req, 'payment.refund', 'order', r.order_id, { refund: r.id, amount, reason, state: r.state });
  return { id: r.id, state: r.state, error: r.error };
}));

/* ================= analytics ================= */
payments.get('/payments/analytics', view, h(async (req) => {
  const days = Math.floor(num(req.query.days ?? 30, 'days', { min: 1, max: 366 }));
  const from = new Date(+istStart(today()) - (days - 1) * 86400_000);
  const orders = await col('orders'), match = { env: phonepeEnv(), created_at: { $gte: from } }, paid = { $in: ['$status', PAID_STATES] };
  const [byStatus, byDay, byMethod, byProduct, refunds, channels] = await Promise.all([
    orders.aggregate([{ $match: match }, { $group: { _id: '$status', n: { $sum: 1 } } }]).toArray(),
    orders.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { date: '$created_at', format: '%Y-%m-%d', timezone: 'Asia/Kolkata' } }, orders: { $sum: 1 }, paid: { $sum: { $cond: [paid, 1, 0] } }, amount: { $sum: { $cond: [paid, '$amount', 0] } } } }, { $sort: { _id: 1 } }]).toArray(),
    orders.aggregate([{ $match: { ...match, status: { $in: PAID_STATES } } }, { $group: { _id: '$payment_method', n: { $sum: 1 }, amount: { $sum: '$amount' } } }, { $sort: { amount: -1 } }]).toArray(),
    orders.aggregate([{ $match: { ...match, status: { $in: PAID_STATES } } }, { $group: { _id: { $cond: [{ $eq: ['$kind', 'invoice'] }, 'Invoices', '$title'] }, n: { $sum: 1 }, amount: { $sum: '$amount' } } }, { $sort: { amount: -1 } }, { $limit: 10 }]).toArray(),
    orders.aggregate([{ $match: match }, { $group: { _id: null, paise: { $sum: '$refunded_paise' } } }]).toArray(),
    (await col('comm_outbox')).aggregate([{ $match: { created_at: { $gte: from }, event: { $ne: 'test' } } }, { $group: { _id: { channel: '$channel', status: '$status' }, n: { $sum: 1 } } }]).toArray(),
  ]);
  const n = (...keys: string[]) => byStatus.filter((s) => keys.includes(s._id)).reduce((a, s) => a + s.n, 0);
  const channel = (c: string) => {
    const of = (...st: string[]) => channels.filter((x) => x._id.channel === c && st.includes(x._id.status)).reduce((a, x) => a + x.n, 0);
    const sent = of('sent', 'delivered', 'read'), failed = of('failed'), delivered = of('delivered', 'read');
    // Plain SMTP reports acceptance only, so a delivery figure is given for WhatsApp alone.
    return { sent, failed, waiting: of('pending', 'processing', 'retry', 'not_configured'), skipped: of('skipped'), delivered: c === 'whatsapp' ? delivered : null, read: c === 'whatsapp' ? of('read') : null, sent_rate: sent + failed ? Math.round((100 * sent) / (sent + failed)) : null, delivery_rate: c === 'whatsapp' && sent ? Math.round((100 * delivered) / sent) : null };
  };
  const success = n(...PAID_STATES), failed = n('failed');
  const collected = round2(byDay.reduce((a, d) => a + d.amount, 0)), refunded = (refunds[0]?.paise ?? 0) / 100;
  return {
    days, environment: phonepeEnv(), transactions: n(...ORDER_STATUS.map((s) => s[0])), successful: success, failed, pending: n('created', 'pending'), not_completed: n('expired'), review: n('review'),
    success_rate: success + failed ? Math.round((100 * success) / (success + failed)) : null, collected, refunded, net: round2(collected - refunded),
    by_day: byDay.map((d) => ({ day: d._id, orders: d.orders, paid: d.paid, amount: round2(d.amount) })), by_method: byMethod.map((m) => ({ method: m._id ?? '—', n: m.n, amount: round2(m.amount) })), by_product: byProduct.map((p) => ({ title: p._id, n: p.n, amount: round2(p.amount) })),
    email: channel('email'), whatsapp: channel('whatsapp'),
  };
}));

payments.get('/payments/export', view, h(async (req, res) => {
  const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
  const rows = await find('orders', orderFilter(req.query), { sort: { id: -1 }, limit: 20_000 });
  const at = (d: Date | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' }) : '');
  const table: Table = {
    title: 'Online transactions', columns: ['Order ID', 'Created', 'Customer', 'Email', 'WhatsApp', 'Type', 'Product / service', 'Amount (₹)', 'Taxable (₹)', 'GST (₹)', 'GST %', 'Status', 'Payment method', 'Transaction ID', 'PhonePe order ID', 'Paid at', 'Refunded (₹)', 'Environment'],
    rows: rows.map((o) => [o.number, at(o.created_at), o.buyer.name, o.buyer.email, o.buyer.phone, o.kind, o.title, o.amount, o.taxable_amount ?? '', o.gst_amount ?? '', o.gst_rate ?? '', labelOf(ORDER_STATUS, o.status)[0], o.payment_method ?? '', o.transaction_id ?? '', o.phonepe_order_id ?? '', at(o.paid_at), o.refunded_paise / 100, o.env].map(safeCell)),
  };
  const data = format === 'csv' ? await toCsv(table) : await toXlsx(table);
  await audit(req, 'payment.export', 'report', null, { format, rows: rows.length });
  res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="transactions-${today()}.${format}"`);
  res.end(data);
}));

/* ================= switches ================= */
payments.get('/payments/settings', need('payments.view', 'payments.manage', 'comms.manage'), h(async () => ({ ...(await settings()), environment: phonepeEnv(), problem: await paymentsProblem() })));
payments.put('/payments/settings', need('payments.manage', 'comms.manage'), h(async (req) => {
  const patch: Partial<AppSettings> = {};
  // Messages are switched by Communication Center admins, payments by payment managers.
  if (req.user.perms.has('comms.manage')) for (const k of ['email_enabled', 'whatsapp_enabled'] as const) if (typeof req.body?.[k] === 'boolean') patch[k] = req.body[k];
  if (req.user.perms.has('payments.manage') && typeof req.body?.payments_enabled === 'boolean') patch.payments_enabled = req.body.payments_enabled;
  if (!Object.keys(patch).length) throw bad('Nothing to change.', 'বদলানোর কিছু নেই।');
  await saveSettings(patch, req.user.id);
  await audit(req, 'settings.change', 'settings', null, patch);
  return { ok: true, ...(await settings()) };
}));
