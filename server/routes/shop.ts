/**
 * Public checkout (no sign-in): product list, "Pay now", the result page, and PhonePe's webhook.
 * The result page opens with a long random link token, never with the order number. Nothing sent by the browser can mark an order paid.
 */
import { Router, type Request, type Response } from 'express';
import { createHash } from 'node:crypto';
import { col, find, one, updateWhere } from '../db';
import { bad, h, idOf, limiter, notFound, optText, text } from '../lib';
import { createProductOrder, paymentsProblem, publicOrder, settleOrder, settleRefund } from '../payments';
import { validCallback } from '../phonepe';
import { validEmail, waNumber } from '../comms';
import { customerSession } from './customerportal';
import { containsCredential } from '../../shared/core';
import { PAID_STATES, gstSplit } from '../../shared/payments';

export const shop = Router();
const payLimit = limiter('checkout', () => Number(process.env.CHECKOUT_LIMIT || 10), 10 * 60_000);
const viewLimit = limiter('orders', () => Number(process.env.ORDER_VIEW_LIMIT || 120), 60_000);
shop.use('/shop', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

shop.get('/shop/products', h(async (req) => {
  const me = await customerSession(req);
  return {
    available: !(await paymentsProblem()), support: process.env.SUPPORT_CONTACT || null,
    // Only a signed-in customer sees their own details here, to fill in the form.
    buyer: me ? { name: me.account.name, email: me.account.email, phone: me.account.phone ?? me.customer.phone ?? '', business: me.customer.business_name ?? me.customer.restaurant_name } : null,
    products: (await find('products', { active: true, deleted_at: null }, { sort: { id: 1 } })).map((p) => ({ id: p.id, kind: p.kind, name: [p.name_en, p.name_bn || p.name_en], description: [p.description_en ?? '', p.description_bn || p.description_en || ''], price: p.price, gst_rate: p.gst_rate, ...gstSplit(p.price, p.gst_rate) })),
  };
}));

shop.post('/shop/orders', payLimit, h(async (req) => {
  const b = req.body ?? {};
  if (containsCredential(b)) throw bad('Do not type passwords, OTPs, PINs or card numbers here. PhonePe asks for payment details on its own page.', 'এখানে password, OTP, PIN বা card নম্বর লিখবেন না। Payment-এর তথ্য PhonePe নিজের page-এ চাইবে।');
  const email = String(b.email ?? '').trim().toLowerCase().slice(0, 200), phone = waNumber(b.phone);
  const errors: Record<string, string> = {};
  if (!optText(b.name)) errors.name = 'required';
  if (!validEmail(email)) errors.email = email ? 'invalid' : 'required';
  if (!phone) errors.phone = b.phone ? 'invalid' : 'required';
  if (Object.keys(errors).length) throw bad('Some details are missing or not valid.', 'কিছু তথ্য বাকি বা সঠিক নয়।', errors);
  const key = String(b.idempotency_key ?? '');
  if (!/^[\w-]{16,80}$/.test(key)) throw bad('Reload the page and try again.', 'Page reload করে আবার চেষ্টা করুন।');
  // A signed-in customer's order goes to their own account. Everyone else becomes a new customer record after payment.
  const me = await customerSession(req);
  const o = await createProductOrder({
    product_id: idOf(b.product_id), expected_price: Number(b.expected_price), idempotency_key: key, language: b.language === 'bn' ? 'bn' : 'en', whatsapp_consent: b.whatsapp_consent === true,
    buyer: { name: text(b.name, 'Name', 'নাম', 200), email, phone: phone!, business: optText(b.business, 200), account_id: me?.account.id ?? null }, customer_id: me?.customer.id ?? null, ip: req.ip,
  });
  return { token: o.access_token, redirect_url: o.status === 'pending' ? o.redirect_url : null };
}));

shop.get('/shop/orders/:token', viewLimit, h(async (req) => {
  const o = await one('orders', { access_token: String(req.params.token) });
  if (!o) throw notFound();
  const finished = PAID_STATES.includes(o.status) ? o.fulfilled_at : o.status === 'review';
  // Ask PhonePe at most once every 3 seconds per order, however many tabs are open.
  const recent = o.last_checked_at && Date.now() - +o.last_checked_at < 3000;
  return publicOrder(finished || recent ? o : await settleOrder(o.id));
}));

/**
 * PhonePe webhook. The body only tells us WHICH order or refund to look at; the result always comes from PhonePe's status API.
 * A repeated delivery is recognised and ignored. PhonePe expects an answer within 3 to 5 seconds, so slow work continues after it.
 */
export async function phonepeWebhook(req: Request, res: Response) {
  if (!validCallback(req.headers.authorization)) return res.sendStatus(401);
  const raw: Buffer = (req as any).rawBody ?? Buffer.from('');
  const p = req.body?.payload ?? {};
  const merchantOrderId = String(p.merchantOrderId ?? p.originalMerchantOrderId ?? '').slice(0, 80), merchantRefundId = p.merchantRefundId ? String(p.merchantRefundId).slice(0, 80) : null;
  const dedupe = createHash('sha256').update(raw).digest('hex');
  const events = await col('webhook_events');
  const seen = await events.updateOne({ provider: 'phonepe', dedupe }, { $setOnInsert: { provider: 'phonepe', dedupe, id: Date.now() * 1000 + Math.floor(Math.random() * 1000), event: String(req.body?.event ?? req.body?.type ?? '').slice(0, 80), merchant_order_id: merchantOrderId, merchant_refund_id: merchantRefundId, state: String(p.state ?? '').slice(0, 30), received_at: new Date(), done_at: null }, $inc: { deliveries: 1 } }, { upsert: true });
  if (!seen.upsertedCount && (await one('webhook_events', { provider: 'phonepe', dedupe }))?.done_at) return res.status(200).json({ ok: true, duplicate: true });
  const work = (async () => {
    if (merchantRefundId) { const r = await one('refunds', { merchant_refund_id: merchantRefundId }); if (r) await settleRefund(r.id); }
    else { const o = await one('orders', { merchant_order_id: merchantOrderId }); if (o) { await updateWhere('orders', { id: o.id, next_check_at: null, status: { $nin: PAID_STATES } }, { next_check_at: new Date(Date.now() + 60_000) }); await settleOrder(o.id); } }
    await events.updateOne({ provider: 'phonepe', dedupe }, { $set: { done_at: new Date() } });
  })().catch((e) => console.error('phonepe webhook', (e as Error).message)); // the background check picks it up
  await Promise.race([work, new Promise((r) => setTimeout(r, 3000).unref())]);
  res.status(200).json({ ok: true });
}
