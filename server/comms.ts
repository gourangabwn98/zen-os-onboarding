/**
 * Customer communication engine.
 *   Business event → rule (channels) → template (EN/BN, admin overrides) → outbox per channel → provider → delivery result → audit.
 *
 * Safety rules
 *  - emit() is idempotent: the same event key never produces messages twice (unique indexes on comm_events and comm_outbox).
 *  - emit() never throws into the business operation that called it; failures are logged and visible to admins.
 *  - Nothing is marked "sent" unless a configured provider accepted it. Without a provider the message waits as "not_configured".
 *  - TEST MODE is ON unless COMMS_TEST_MODE=false: only addresses listed in COMMS_TEST_RECIPIENTS receive anything.
 *  - WhatsApp is sent only to customers with recorded WhatsApp consent; email can be switched off per customer.
 *  - A message is never sent twice on a guess: if the answer was lost after sending started, it is marked failed for a person to decide.
 *  - Only official APIs: SMTP for email, Meta WhatsApp Cloud API for WhatsApp. Secrets come from environment variables only.
 */
import nodemailer from 'nodemailer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { col, count, find, insert, one, updateWhere } from './db';
import { config } from './config';
import { esc } from './export';
import { settings } from './lib';
import { phonepeConfigured, phonepeEnv, phonepeProblem, phonepeTest, phonepeWebhookConfigured } from './phonepe';
import { COMM_EVENTS, PURCHASE_WA, eventOf, fill, type Channel } from '../shared/comms';

const env = process.env;
export const providers = () => ({
  email: !!(env.SMTP_HOST && env.SMTP_FROM),
  whatsapp: !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID),
  testMode: env.COMMS_TEST_MODE !== 'false',
  testRecipients: (env.COMMS_TEST_RECIPIENTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  webhook: !!env.WHATSAPP_APP_SECRET,
});
const SUPPORT = () => env.SUPPORT_CONTACT || 'support@ezentix.example';

/** Indian mobile numbers to E.164 without “+” (what the WhatsApp API expects). Returns null if not a valid mobile. */
export function waNumber(phone: unknown): string | null {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  if (d.length === 12 && d.startsWith('91') && /^[6-9]/.test(d[2])) return d;
  return null;
}
export const validEmail = (e: unknown): e is string => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export async function prefsFor(customerId: number) {
  return (await one('comm_prefs', { customer_id: customerId })) ?? { customer_id: customerId, email_enabled: true, whatsapp_consent: false, language: null };
}
export async function templateFor(key: string) {
  const base = eventOf(key)!;
  const o = await one('comm_templates', { event: key });
  return { subject: [o?.subject_en || base.subject[0], o?.subject_bn || base.subject[1]], body: [o?.body_en || base.body[0], o?.body_bn || base.body[1]], action: base.action, path: base.path, wa: base.wa };
}
async function channelsFor(key: string): Promise<Channel[]> {
  const r = await one('comm_rules', { event: key });
  if (r && r.enabled === false) return [];
  return (r?.channels ?? eventOf(key)!.channels) as Channel[];
}

/** Branded, responsive transactional email. All variable text is escaped. */
export function emailHtml(subject: string, body: string, action: string, link: string, lang: 0 | 1, details: [string, string][] = []) {
  const foot = lang ? 'আপনি এই email পাচ্ছেন কারণ আপনি eZentix Labs LLP-এর গ্রাহক। Portal-এর Profile পাতা থেকে notification বদলাতে পারেন।' : 'You receive this email because you are a customer of eZentix Labs LLP. You can change notification preferences in your portal profile.';
  const line = (i: number) => (i ? 'border-top:1px solid #dbe5e2;' : '');
  const table = details.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dbe5e2;border-radius:12px;margin:0 0 22px;font-size:14px">${details.map(([k, v], i) => `<tr><td style="${line(i)}padding:10px 14px;color:#5a6d69">${esc(k)}</td><td align="right" style="${line(i)}padding:10px 14px;font-weight:700;word-break:break-word">${esc(v)}</td></tr>`).join('')}</table>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#eef3f2;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#12211f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f2;padding:24px 10px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 18px rgba(12,43,40,.08)">
<tr><td style="background-color:#0c2b28;background-image:linear-gradient(135deg,#0c2b28,#0f766e);padding:22px 28px;color:#fff">
${env.COMPANY_LOGO_URL ? `<img src="${esc(env.COMPANY_LOGO_URL)}" alt="eZentix Labs LLP" height="36" style="display:block;margin-bottom:8px">` : ''}<div style="font-size:18px;font-weight:700">eZentix Labs LLP</div><div style="font-size:12px;opacity:.8">Zen OS · Customer communication</div></td></tr>
<tr><td style="padding:28px"><h1 style="font-size:20px;margin:0 0 12px">${esc(subject)}</h1><p style="font-size:15px;line-height:1.6;margin:0 0 22px;white-space:pre-line">${esc(body)}</p>
${table}<a href="${esc(link)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">${esc(action)}</a>
<p style="font-size:13px;color:#5a6d69;margin:24px 0 0">${lang ? 'সাহায্য দরকার?' : 'Need help?'} ${esc(SUPPORT())}</p></td></tr>
<tr><td style="padding:16px 28px;background:#f7faf9;font-size:11px;color:#5a6d69">${esc(foot)}<br>eZentix Labs LLP · ${lang ? 'এই email-এ কখনো password বা OTP চাওয়া হয় না।' : 'We never ask for passwords or OTPs by email.'}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Labels and values shown as a table in the purchase email. */
export function purchaseDetails(v: Record<string, unknown>, lang: 0 | 1): [string, string][] {
  const rows: [string, string, unknown][] = [
    ['Product / service', 'Product / service', v.product], ['Order ID', 'Order ID', v.reference], ['Amount paid', 'পরিশোধ করা টাকা', v.amount],
    ['Payment status', 'Payment-এর অবস্থা', lang ? 'সফল (SUCCESS)' : 'SUCCESS'], ['Transaction ID', 'Transaction ID', v.transaction], ['Payment date', 'Payment-এর তারিখ', v.date],
  ];
  return rows.map(([en, bn, x]) => [lang ? bn : en, String(x ?? '')]);
}

/**
 * Records a business event and queues the customer messages for it. Idempotent on `key`.
 * vars: name, business, project, detail, reference, amount, date, link (absolute or a portal path).
 */
export async function emit(event: string, customerId: number, vars: Record<string, unknown>, key: string): Promise<void> {
  try { await emitOrThrow(event, customerId, vars, key); }
  catch (err) { console.error('comms.emit failed', event, (err as Error).message); } // never blocks the business operation
}
export interface EmitOptions { order_id?: number; to?: { email: string | null; phone: string | null; name: string; lang: 'en' | 'bn'; whatsapp_consent: boolean } }
/**
 * emit() for callers that must know whether it worked (they call again if it throws). An event interrupted half way is
 * completed by the next call: the unique index on the outbox stops any message from being queued twice.
 * opts.to sends to exactly that person (an online buyer) instead of every contact of the customer.
 */
export async function emitOrThrow(event: string, customerId: number, vars: Record<string, unknown>, key: string, opts: EmitOptions = {}): Promise<void> {
  const def = eventOf(event);
  if (!def) throw new Error(`unknown event ${event}`);
  try { await insert('comm_events', { key, event, customer_id: customerId, vars, done: false }); }
  catch (e: any) {
    if (e?.code !== 11000) throw e;
    if ((await one('comm_events', { key }))?.done !== false) return; // already handled once
  }
  const finish = () => updateWhere('comm_events', { key }, { done: true });
  const c = await one('customers', { id: customerId });
  if (!c) { await finish(); return; }
  const accounts = await find('customer_accounts', { customer_id: customerId, active: true });
  const prefs = await prefsFor(customerId);
  const on = await settings();
  const tpl = await templateFor(event);
  const purchase = event === 'purchase_confirmed';
  const rawLink = String(vars.link ?? tpl.path);
  const link = /^https?:/.test(rawLink) ? rawLink : `${config.publicUrl}/customer${rawLink.startsWith('/') ? rawLink : '/' + rawLink}`;
  const base: Record<string, unknown> = { name: accounts[0]?.name || c.owner_name || c.contact_person || c.restaurant_name, business: c.business_name || c.restaurant_name, company: config.company, support: SUPPORT(), project: c.restaurant_name, ...vars, link };
  for (const channel of await channelsFor(event)) {
    if (channel === 'portal') {
      for (const a of accounts) if (!(await one('customer_notifications', { account_id: a.id, event_key: key })))
        await insert('customer_notifications', { account_id: a.id, customer_id: customerId, event, title_en: fill(tpl.subject[0], base), title_bn: fill(tpl.subject[1], base), link: def.path.startsWith('{') ? '/' : def.path, read_at: null, event_key: key });
      continue;
    }
    const recipients: string[] = opts.to
      ? [(channel === 'email' ? (validEmail(opts.to.email) ? opts.to.email.toLowerCase() : null) : waNumber(opts.to.phone)) ?? '']
      : channel === 'email'
        ? [...new Set([...accounts.map((a) => a.email), c.email].filter(validEmail).map((e) => e.toLowerCase()))]
        : [...new Set([...accounts.map((a) => waNumber(a.phone)), waNumber(c.phone)].filter(Boolean) as string[])];
    for (const to of recipients.slice(0, 5)) {
      const acc = accounts.find((a) => (channel === 'email' ? a.email?.toLowerCase() === to : waNumber(a.phone) === to));
      const lang: 0 | 1 = (opts.to?.lang ?? prefs.language ?? acc?.language) === 'bn' ? 1 : 0;
      const subject = fill(tpl.subject[lang], base), body = fill(tpl.body[lang], base), action = tpl.action[lang];
      const consent = opts.to ? opts.to.whatsapp_consent : prefs.whatsapp_consent;
      let skip: [code: string, reason: string] | null = null;
      if (!to) skip = ['no_contact', channel === 'email' ? 'No valid email address' : 'No valid WhatsApp number'];
      else if (channel === 'email') skip = !on.email_enabled ? ['disabled', 'Email sending is switched off by an administrator'] : prefs.email_enabled === false ? ['opted_out', 'Customer switched off email'] : null;
      else skip = !on.whatsapp_enabled ? ['disabled', 'WhatsApp sending is switched off by an administrator'] : !consent ? ['no_consent', 'No WhatsApp consent recorded'] : !tpl.wa ? ['no_template', 'No WhatsApp template for this event'] : null;
      try {
        await insert('comm_outbox', { event_key: key, event, channel, customer_id: customerId, order_id: opts.order_id ?? null, to, lang: lang ? 'bn' : 'en', subject, body, action, link,
          wa_template: purchase ? purchaseTemplateName() : tpl.wa ?? null, details: purchase ? purchaseDetails(base, lang) : null,
          wa_params: (purchase ? PURCHASE_WA.params.map((k) => base[k]) : [opts.to?.name ?? acc?.name ?? base.name, `${body} ${link}`]).map((x) => String(x ?? '')),
          status: skip ? 'skipped' : 'pending', skip_code: skip?.[0] ?? null, reason: skip?.[1] ?? null, attempts: 0, next_attempt_at: new Date(), last_error: null, provider_id: null, sent_at: null, delivered_at: null, read_at: null, created_at: new Date() });
      } catch (e: any) { if (e?.code !== 11000) throw e; }
    }
  }
  await finish();
}

/* ================= providers ================= */
/** The provider may already have taken the message but its answer was lost. Retrying could send it twice. */
class UnknownOutcome extends Error {}

let mail: { key: string; transport: nodemailer.Transporter } | null = null;
function mailer() {
  const key = [env.SMTP_HOST, env.SMTP_PORT, env.SMTP_SECURE, env.SMTP_USER, env.SMTP_PASSWORD].join('|');
  if (mail?.key !== key) mail = { key, transport: nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === 'true', connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined }) };
  return mail.transport;
}
async function sendEmail(m: any): Promise<string> {
  const details = (m.details ?? []) as [string, string][];
  const link = /^https?:/.test(m.link) ? m.link : config.publicUrl + m.link;
  const text = [m.body, details.map(([k, v]) => `${k}: ${v}`).join('\n'), `${m.action}: ${link}`, SUPPORT()].filter(Boolean).join('\n\n');
  try {
    const info = await mailer().sendMail({ from: env.SMTP_FROM, to: m.to, subject: m.subject, text, html: emailHtml(m.subject, m.body, m.action, link, m.lang === 'bn' ? 1 : 0, details) });
    return String(info.messageId ?? '');
  } catch (e: any) {
    // The connection broke while the message itself was being handed over and no SMTP reply came back.
    if (e?.command === 'DATA' && !e?.responseCode) throw new UnknownOutcome(`Connection lost while sending (${e.message})`);
    throw e;
  }
}

const graph = (path: string) => `https://graph.facebook.com/${env.WHATSAPP_API_VERSION || 'v25.0'}/${path}`;
const bearer = () => ({ Authorization: `Bearer ${env.WHATSAPP_TOKEN}` });
/** Template variables may not contain line breaks, tabs or long runs of spaces. */
const waText = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 900) || '-';
async function sendWhatsApp(m: any): Promise<string> {
  const test = m.event === 'test'; // hello_world is approved in en_US and takes no variables
  const code = test ? env.WHATSAPP_TEST_TEMPLATE_LANG || 'en_US' : m.lang === 'bn' ? env.WHATSAPP_LANG_BN || 'bn' : env.WHATSAPP_LANG_EN || 'en';
  // General templates have two body variables: {{1}} the customer's name, {{2}} the message. The purchase template is described in PURCHASE_WA.
  const params: unknown[] = m.wa_params ?? ['', `${m.body} ${m.link}`];
  let r: globalThis.Response;
  try {
    r = await fetch(graph(`${env.WHATSAPP_PHONE_NUMBER_ID}/messages`), {
      method: 'POST', headers: { ...bearer(), 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ messaging_product: 'whatsapp', to: m.to, type: 'template', template: { name: m.wa_template, language: { code }, ...(test ? {} : { components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: waText(p) })) }] }) } }),
    });
  } catch (e: any) {
    if (['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(e?.cause?.code)) throw new Error(`WhatsApp could not be reached (${e.cause.code})`);
    throw new UnknownOutcome('WhatsApp did not answer after the message was handed over');
  }
  const json: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json?.error?.message ?? `WhatsApp API ${r.status}`);
  return String(json?.messages?.[0]?.id ?? '');
}

/* ================= outbox ================= */
const MAX_ATTEMPTS = 5;
const STUCK_MS = 10 * 60_000;
/** Sends what is due. Safe to call often and from several places: each message is claimed atomically first. */
export async function processOutbox(limit = 25) {
  const p = providers(), on = await settings();
  // Still "processing" after 10 minutes: the server stopped while sending. It may have gone out, so a person decides.
  const stuck = new Date(Date.now() - STUCK_MS);
  await (await col('comm_outbox')).updateMany({ status: 'processing', $or: [{ claimed_at: { $lt: stuck } }, { claimed_at: { $exists: false }, created_at: { $lt: stuck } }] },
    { $set: { status: 'failed', last_error: 'Interrupted while sending. It may have been delivered; check before retrying.' } });
  const due = await find('comm_outbox', { status: { $in: ['pending', 'retry', 'not_configured'] }, next_attempt_at: { $lte: new Date() } }, { sort: { id: 1 }, limit });
  for (const m of due) {
    const email = m.channel === 'email';
    const move = (patch: Record<string, unknown>) => updateWhere('comm_outbox', { id: m.id, status: m.status }, patch);
    if (!(email ? on.email_enabled : on.whatsapp_enabled)) { await move({ status: 'skipped', skip_code: 'disabled', reason: `${email ? 'Email' : 'WhatsApp'} sending is switched off by an administrator` }); continue; }
    if (!(email ? p.email : p.whatsapp)) { await move({ status: 'not_configured', reason: `${m.channel} provider not configured`, next_attempt_at: new Date(Date.now() + 5 * 60_000) }); continue; }
    if (p.testMode && !p.testRecipients.includes(String(m.to).toLowerCase())) { await move({ status: 'skipped', skip_code: 'test_mode', reason: 'Test mode: recipient is not a listed test recipient' }); continue; }
    const claimed = await updateWhere('comm_outbox', { id: m.id, status: m.status }, { status: 'processing', claimed_at: new Date(), reason: null }, { $inc: { attempts: 1 } });
    if (!claimed) continue;
    let providerId: string;
    try { providerId = email ? await sendEmail(m) : await sendWhatsApp(m); }
    catch (e) {
      const attempts = claimed.attempts, unknown = e instanceof UnknownOutcome;
      await updateWhere('comm_outbox', { id: m.id }, { status: unknown || attempts >= MAX_ATTEMPTS ? 'failed' : 'retry', last_error: ((e as Error).message + (unknown ? '. It may have been delivered; check before retrying.' : '')).slice(0, 500), next_attempt_at: new Date(Date.now() + 2 ** attempts * 60_000) });
      continue;
    }
    await updateWhere('comm_outbox', { id: m.id }, { status: 'sent', sent_at: new Date(), provider_id: providerId, last_error: null, test: p.testMode });
    // A delivery receipt can arrive before the message id was saved; apply any that did.
    if (!email && providerId) for (const x of await find('wa_receipts', { provider_id: providerId }, { sort: { at: 1 } })) await applyReceipt(x);
  }
}

/** Receipts may come late or out of order: a message only moves forward (sent → delivered → read). */
const FROM: Record<string, string[]> = { sent: ['processing'], delivered: ['processing', 'sent', 'failed'], read: ['processing', 'sent', 'delivered', 'failed'], failed: ['processing', 'sent'] };
async function applyReceipt(x: { provider_id: string; status: string; at: Date; errors?: string | null }) {
  const mine = { provider_id: x.provider_id, channel: 'whatsapp' };
  await updateWhere('comm_outbox', { ...mine, status: { $in: FROM[x.status] } }, { status: x.status, last_error: x.status === 'failed' ? x.errors ?? 'WhatsApp could not deliver this message' : null });
  if (x.status === 'delivered' || x.status === 'read') await updateWhere('comm_outbox', { ...mine, delivered_at: null }, { delivered_at: x.at });
  if (x.status === 'read') await updateWhere('comm_outbox', { ...mine, read_at: null }, { read_at: x.at });
}

/** Admin "retry now" for a failed / waiting message, or one skipped only because sending was switched off or in test mode. */
export async function retryMessage(id: number) {
  return updateWhere('comm_outbox', { id, $or: [{ status: { $in: ['failed', 'retry', 'not_configured'] } }, { status: 'skipped', skip_code: { $in: ['disabled', 'test_mode'] } }] },
    { status: 'pending', next_attempt_at: new Date(), last_error: null, reason: null, skip_code: null, attempts: 0 });
}

/* ================= connection checks ================= */
export type Provider = 'phonepe' | 'email' | 'whatsapp';
/** Changes when the settings change, so an old success is never shown for new credentials. */
const fingerprint = (p: Provider) => createHash('sha256').update(JSON.stringify(
  p === 'phonepe' ? [phonepeEnv(), env.PHONEPE_CLIENT_ID, env.PHONEPE_CLIENT_SECRET, env.PHONEPE_CLIENT_VERSION]
    : p === 'email' ? [env.SMTP_HOST, env.SMTP_PORT, env.SMTP_SECURE, env.SMTP_USER, env.SMTP_PASSWORD, env.SMTP_FROM]
      : [env.WHATSAPP_TOKEN, env.WHATSAPP_PHONE_NUMBER_ID, env.WHATSAPP_API_VERSION])).digest('hex');
const isConfigured = (p: Provider) => (p === 'phonepe' ? phonepeConfigured() : providers()[p]);
async function graphGet(path: string) {
  const r = await fetch(graph(path), { headers: bearer(), signal: AbortSignal.timeout(15_000) });
  const json: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json?.error?.message ?? `WhatsApp API ${r.status}`);
  return json;
}
/** A real sign-in to the provider. It sends no message and moves no money. */
export async function testProvider(p: Provider): Promise<{ ok: boolean; error: string | null; info: string | null }> {
  if (!isConfigured(p)) return { ok: false, error: 'Not configured', info: null };
  let error: string | null = null, info: string | null = null;
  try {
    if (p === 'phonepe') { await phonepeTest(); info = phonepeEnv(); }
    else if (p === 'email') { await mailer().verify(); info = String(env.SMTP_HOST); }
    else { const n = await graphGet(`${env.WHATSAPP_PHONE_NUMBER_ID}?fields=display_phone_number,verified_name,quality_rating`); info = [n.verified_name, n.display_phone_number].filter(Boolean).join(' · '); }
  } catch (e) { error = String((e as Error).message).slice(0, 300); }
  const now = new Date(), print = fingerprint(p);
  await (await col('provider_checks')).updateOne({ provider: p }, { $set: { provider: p, ok: !error, error, info, checked_at: now, fingerprint: print, ...(error ? {} : { last_ok_at: now, ok_fingerprint: print }) } }, { upsert: true });
  return { ok: !error, error, info };
}
async function connection(p: Provider) {
  const configured = isConfigured(p), c = await one('provider_checks', { provider: p }), print = fingerprint(p);
  const current = configured && c?.fingerprint === print;
  return { configured, state: !configured ? 'not_configured' : !current ? 'untested' : c.ok ? 'connected' : 'error', error: current ? c.error : null, info: current ? c.info : null, checked_at: current ? c.checked_at : null, last_ok_at: configured && c?.ok_fingerprint === print ? c.last_ok_at : null };
}

/* ================= WhatsApp templates at Meta ================= */
export const purchaseTemplateName = () => env.WHATSAPP_PURCHASE_TEMPLATE || PURCHASE_WA.name;
export async function waTemplates() {
  if (!providers().whatsapp || !env.WHATSAPP_BUSINESS_ACCOUNT_ID) return { available: false, reason: 'Set WHATSAPP_BUSINESS_ACCOUNT_ID (the WABA ID) to see the templates registered at Meta.', rows: [] };
  try { return { available: true, reason: null, rows: ((await graphGet(`${env.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates?fields=name,language,status,category,rejected_reason&limit=200`)).data ?? []) as any[] }; }
  catch (e) { return { available: false, reason: String((e as Error).message).slice(0, 300), rows: [] }; }
}
/** Sends the purchase template (English and Bengali) to Meta for approval. */
export async function submitPurchaseTemplate() {
  const out: { language: string; ok: boolean; status: string }[] = [];
  for (const [i, language] of [env.WHATSAPP_LANG_EN || 'en', env.WHATSAPP_LANG_BN || 'bn'].entries()) {
    const r = await fetch(graph(`${env.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates`), { method: 'POST', headers: { ...bearer(), 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ name: purchaseTemplateName(), language, category: 'UTILITY', components: [{ type: 'BODY', text: PURCHASE_WA.body[i], example: { body_text: [PURCHASE_WA.example] } }] }) });
    const json: any = await r.json().catch(() => ({}));
    out.push({ language, ok: r.ok, status: String(json?.status ?? json?.error?.error_user_msg ?? json?.error?.message ?? r.status).slice(0, 300) });
  }
  return out;
}

export async function commsStatus() {
  const p = providers();
  const last = async (status: unknown, by: string) => (await one('comm_outbox', { status }, { sort: { [by]: -1, id: -1 }, projection: { sent_at: 1, created_at: 1, channel: 1, last_error: 1 } })) ?? null;
  return {
    phonepe: { ...(await connection('phonepe')), environment: phonepeEnv(), problem: phonepeProblem(), webhook_secret: phonepeWebhookConfigured(), webhook_url: `${config.backendUrl}/webhooks/phonepe` },
    email: { ...(await connection('email')), from: p.email ? env.SMTP_FROM : null, host: p.email ? env.SMTP_HOST : null },
    whatsapp: { ...(await connection('whatsapp')), phone_number_id: p.whatsapp ? `…${String(env.WHATSAPP_PHONE_NUMBER_ID).slice(-4)}` : null, webhook_secret: p.webhook && !!env.WHATSAPP_VERIFY_TOKEN, webhook_url: `${config.backendUrl}/webhooks/whatsapp`, purchase_template: purchaseTemplateName() },
    settings: await settings(),
    test_mode: p.testMode, test_recipients: p.testRecipients.length,
    counts: Object.fromEntries(await Promise.all(['pending', 'processing', 'sent', 'delivered', 'read', 'failed', 'retry', 'not_configured', 'skipped'].map(async (s) => [s, await count('comm_outbox', { status: s })]))),
    last_sent: await last({ $in: ['sent', 'delivered', 'read'] }, 'sent_at'), last_failed: await last('failed', 'id'),
    events: COMM_EVENTS.length,
  };
}

/** Meta WhatsApp webhook: verification (GET) and delivery receipts (POST, signed with the app secret). */
export async function whatsappWebhook(req: Request, res: Response) {
  if (req.method === 'GET') {
    const ok = env.WHATSAPP_VERIFY_TOKEN && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === env.WHATSAPP_VERIFY_TOKEN;
    return ok ? res.status(200).type('text/plain').send(String(req.query['hub.challenge'] ?? '')) : res.sendStatus(403);
  }
  const secret = env.WHATSAPP_APP_SECRET;
  const sig = String(req.headers['x-hub-signature-256'] ?? '');
  const raw: Buffer = (req as any).rawBody ?? Buffer.from('');
  const expected = secret ? 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex') : '';
  if (!secret || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.sendStatus(401);
  const statuses = (req.body?.entry ?? []).flatMap((e: any) => e.changes ?? []).flatMap((c: any) => c.value?.statuses ?? []);
  for (const s of statuses) {
    if (!FROM[s.status] || !s.id) continue;
    const x = { provider_id: String(s.id), status: String(s.status), at: Number(s.timestamp) ? new Date(Number(s.timestamp) * 1000) : new Date(), errors: s.status === 'failed' ? JSON.stringify((s.errors ?? []).map((e: any) => ({ code: e.code, title: e.title, message: e.message }))).slice(0, 500) : null };
    // Kept for a week, in case it arrived before the message id was saved.
    await (await col('wa_receipts')).updateOne({ provider_id: x.provider_id, status: x.status }, { $setOnInsert: x }, { upsert: true });
    await applyReceipt(x);
  }
  res.sendStatus(200);
}
