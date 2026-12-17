/** Admin Communication Center API: provider status, outbox and retries, templates, rules, manual sends. */
import { Router } from 'express';
import { attach, col, count, find, insert, one } from '../db';
import { audit, bad, customerFor, h, idOf, need, notFound, num, optText, pick } from '../lib';
import { commsStatus, emit, processOutbox, providers, retryMessage } from '../comms';
import { COMM_EVENTS, eventOf, type Channel } from '../../shared/comms';

export const commsAdmin = Router();
const gate = need('comms.manage');

commsAdmin.get('/comms/status', gate, h(async () => commsStatus()));

commsAdmin.get('/comms/outbox', gate, h(async (req) => {
  const filter: any = {};
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.customer) filter.customer_id = idOf(req.query.customer);
  if (req.query.channel) filter.channel = String(req.query.channel);
  const page = Math.floor(num(req.query.page ?? 1, 'page', { min: 1, max: 1e6 }));
  const total = await count('comm_outbox', filter);
  const rows = await attach(await find('comm_outbox', filter, { sort: { id: -1 }, skip: (page - 1) * 50, limit: 50 }), 'customers', 'customer_id', 'restaurant_name', 'restaurant_name');
  return { rows, total, page, pageSize: 50 };
}));
commsAdmin.post('/comms/outbox/:id/retry', gate, h(async (req) => {
  const m = await retryMessage(idOf(req.params.id));
  if (!m) throw bad('Only failed, retrying or not-configured messages can be retried.', 'শুধু ব্যর্থ বা অপেক্ষমাণ message আবার পাঠানো যায়।');
  await audit(req, 'comms.retry', 'comm_outbox', m.id);
  await processOutbox(5);
  return { ok: true, status: (await one('comm_outbox', { id: m.id }))?.status };
}));

commsAdmin.get('/comms/templates', gate, h(async () => {
  const overrides = await find('comm_templates');
  const rules = await find('comm_rules');
  return COMM_EVENTS.map((e) => ({ ...e, override: overrides.find((o) => o.event === e.key) ?? null, rule: rules.find((r) => r.event === e.key) ?? null }));
}));
commsAdmin.put('/comms/templates/:event', gate, h(async (req) => {
  const ev = eventOf(String(req.params.event));
  if (!ev) throw notFound();
  const set: Record<string, unknown> = { event: ev.key, updated_by: req.user.id, updated_at: new Date() };
  for (const k of ['subject_en', 'subject_bn', 'body_en', 'body_bn']) set[k] = optText(req.body?.[k], k.startsWith('subject') ? 200 : 2000);
  if (/\b(password|otp|pin)\s*[:=]/i.test(JSON.stringify(set))) throw bad('Templates must never contain passwords, OTPs or PINs.', 'Template-এ password, OTP বা PIN রাখা যাবে না।');
  await (await col('comm_templates')).updateOne({ event: ev.key }, { $set: set }, { upsert: true });
  await audit(req, 'comms.template', 'comm_template', null, { event: ev.key });
  return { ok: true };
}));
commsAdmin.put('/comms/rules/:event', gate, h(async (req) => {
  const ev = eventOf(String(req.params.event));
  if (!ev) throw notFound();
  const channels = (Array.isArray(req.body?.channels) ? req.body.channels : []).filter((c: string) => ['email', 'whatsapp', 'portal'].includes(c)) as Channel[];
  await (await col('comm_rules')).updateOne({ event: ev.key }, { $set: { event: ev.key, enabled: req.body?.enabled !== false, channels, updated_by: req.user.id, updated_at: new Date() } }, { upsert: true });
  await audit(req, 'comms.rule', 'comm_rule', null, { event: ev.key, enabled: req.body?.enabled !== false, channels });
  return { ok: true };
}));

/** An approved, manual send of one lifecycle message to one customer (goes through the same rules, consent and test mode). */
commsAdmin.post('/customers/:id/comms/send', gate, h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const event = pick<string>(req.body?.event, COMM_EVENTS.map((e) => [e.key, e.title] as const), 'message');
  await emit(event, c.id, { detail: optText(req.body?.detail, 300) ?? '', date: optText(req.body?.date, 30) ?? '', reference: optText(req.body?.reference, 60) ?? '' }, `manual:${event}:${c.id}:${Date.now()}`);
  await audit(req, 'comms.manual_send', 'customer', c.id, { event });
  await processOutbox(10);
  return { ok: true };
}));

/** Sends a test email / WhatsApp, but only to an address listed in COMMS_TEST_RECIPIENTS. */
commsAdmin.post('/comms/test', gate, h(async (req) => {
  const channel = pick<'email' | 'whatsapp'>(req.body?.channel, [['email', ['Email', 'Email']], ['whatsapp', ['WhatsApp', 'WhatsApp']]], 'channel');
  const to = String(req.body?.to ?? '').trim().toLowerCase();
  if (!providers().testRecipients.includes(to)) throw bad('Test messages can only go to an address listed in COMMS_TEST_RECIPIENTS.', 'Test message শুধু COMMS_TEST_RECIPIENTS-এ থাকা ঠিকানায় যায়।');
  const m = await insert('comm_outbox', { event_key: `test:${Date.now()}`, event: 'test', channel, customer_id: null, to, lang: 'en', subject: 'eZentix Zen OS test message', body: 'This is a test message from the Zen OS Communication Center.', action: 'Open Zen OS', link: '/', wa_template: process.env.WHATSAPP_TEST_TEMPLATE || 'hello_world', status: 'pending', attempts: 0, next_attempt_at: new Date(), created_at: new Date(), test: true });
  await audit(req, 'comms.test', 'comm_outbox', m.id, { channel });
  await processOutbox(5);
  return { ok: true, message: await one('comm_outbox', { id: m.id }) };
}));
