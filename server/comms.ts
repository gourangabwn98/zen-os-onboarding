/**
 * Customer communication engine.
 *   Business event → rule (channels) → template (EN/BN, admin overrides) → outbox per channel → provider → delivery result → audit.
 *
 * Safety rules
 *  - emit() is idempotent: the same event key never produces messages twice (unique index on comm_events.key).
 *  - emit() never throws into the business operation that called it; failures are logged and visible to admins.
 *  - Nothing is marked "sent" unless a configured provider accepted it. Without a provider the message waits as "not_configured".
 *  - TEST MODE is ON unless COMMS_TEST_MODE=false: only addresses listed in COMMS_TEST_RECIPIENTS receive anything.
 *  - WhatsApp is sent only to customers with recorded WhatsApp consent; email can be switched off per customer.
 *  - Only official APIs: SMTP for email, Meta WhatsApp Cloud API for WhatsApp. Secrets come from environment variables only.
 */
import nodemailer from 'nodemailer';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { col, count, find, insert, one, updateWhere } from './db';
import { config } from './config';
import { esc } from './export';
import { COMM_EVENTS, eventOf, fill, type Channel } from '../shared/comms';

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
const validEmail = (e: unknown) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export async function prefsFor(customerId: number) {
  return (await one('comm_prefs', { customer_id: customerId })) ?? { customer_id: customerId, email_enabled: true, whatsapp_consent: false, language: null };
}
async function templateFor(key: string) {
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
export function emailHtml(subject: string, body: string, action: string, link: string, lang: 0 | 1) {
  const foot = lang ? 'আপনি এই email পাচ্ছেন কারণ আপনি eZentix Labs LLP-এর গ্রাহক। Portal-এর Profile পাতা থেকে notification বদলাতে পারেন।' : 'You receive this email because you are a customer of eZentix Labs LLP. You can change notification preferences in your portal profile.';
  return `<!doctype html><html><body style="margin:0;background:#eef3f2;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#12211f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f2;padding:24px 10px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 18px rgba(12,43,40,.08)">
<tr><td style="background:linear-gradient(135deg,#0c2b28,#0f766e);padding:22px 28px;color:#fff">
${env.COMPANY_LOGO_URL ? `<img src="${esc(env.COMPANY_LOGO_URL)}" alt="eZentix Labs LLP" height="36" style="display:block;margin-bottom:8px">` : ''}<div style="font-size:18px;font-weight:700">eZentix Labs LLP</div><div style="font-size:12px;opacity:.8">Zen OS · Customer communication</div></td></tr>
<tr><td style="padding:28px"><h1 style="font-size:20px;margin:0 0 12px">${esc(subject)}</h1><p style="font-size:15px;line-height:1.6;margin:0 0 22px">${esc(body)}</p>
<a href="${esc(link)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">${esc(action)}</a>
<p style="font-size:13px;color:#5a6d69;margin:24px 0 0">${lang ? 'সাহায্য দরকার?' : 'Need help?'} ${esc(SUPPORT())}</p></td></tr>
<tr><td style="padding:16px 28px;background:#f7faf9;font-size:11px;color:#5a6d69">${esc(foot)}<br>eZentix Labs LLP · ${lang ? 'এই email-এ কখনো password বা OTP চাওয়া হয় না।' : 'We never ask for passwords or OTPs by email.'}</td></tr>
</table></td></tr></table></body></html>`;
}

/**
 * Records a business event and queues the customer messages for it. Idempotent on `key`.
 * vars: name, business, project, detail, reference, amount, date, link (absolute or a portal path).
 */
export async function emit(event: string, customerId: number, vars: Record<string, unknown>, key: string): Promise<void> {
  try {
    const def = eventOf(event);
    if (!def) throw new Error(`unknown event ${event}`);
    try { await insert('comm_events', { key, event, customer_id: customerId, vars }); }
    catch (e: any) { if (e?.code === 11000) return; throw e; } // already handled once
    const c = await one('customers', { id: customerId });
    if (!c) return;
    const accounts = await find('customer_accounts', { customer_id: customerId, active: true });
    const prefs = await prefsFor(customerId);
    const tpl = await templateFor(event);
    const rawLink = String(vars.link ?? tpl.path);
    const link = /^https?:/.test(rawLink) ? rawLink : `${config.publicUrl}/customer${rawLink.startsWith('/') ? rawLink : '/' + rawLink}`;
    const base = { name: accounts[0]?.name || c.owner_name || c.contact_person || c.restaurant_name, business: c.business_name || c.restaurant_name, company: config.company, support: SUPPORT(), project: c.restaurant_name, ...vars, link };
    for (const channel of await channelsFor(event)) {
      if (channel === 'portal') {
        for (const a of accounts) await insert('customer_notifications', { account_id: a.id, customer_id: customerId, event, title_en: fill(tpl.subject[0], base), title_bn: fill(tpl.subject[1], base), link: def.path.startsWith('{') ? '/' : def.path, read_at: null, event_key: key });
        continue;
      }
      const recipients = channel === 'email'
        ? [...new Set([...accounts.map((a) => a.email), c.email].filter(validEmail).map((e) => String(e).toLowerCase()))]
        : [...new Set([...accounts.map((a) => waNumber(a.phone)), waNumber(c.phone)].filter(Boolean) as string[])];
      for (const to of recipients.slice(0, 5)) {
        const acc = accounts.find((a) => (channel === 'email' ? a.email?.toLowerCase() === to : waNumber(a.phone) === to));
        const lang: 0 | 1 = (prefs.language ?? acc?.language) === 'bn' ? 1 : 0;
        const subject = fill(tpl.subject[lang], base), body = fill(tpl.body[lang], base), action = tpl.action[lang];
        const skip = channel === 'email' ? (prefs.email_enabled === false ? 'Customer switched off email' : null) : (!prefs.whatsapp_consent ? 'No WhatsApp consent recorded' : !tpl.wa ? 'No WhatsApp template for this event' : null);
        try {
          await insert('comm_outbox', { event_key: key, event, channel, customer_id: customerId, to, lang: lang ? 'bn' : 'en', subject, body, action, link, wa_template: tpl.wa ?? null,
            status: skip ? 'skipped' : 'pending', reason: skip, attempts: 0, next_attempt_at: new Date(), last_error: null, provider_id: null, sent_at: null, delivered_at: null, created_at: new Date() });
        } catch (e: any) { if (e?.code !== 11000) throw e; }
      }
    }
  } catch (err) {
    console.error('comms.emit failed', event, (err as Error).message); // never blocks the business operation
  }
}

let transport: nodemailer.Transporter | null = null;
async function sendEmail(m: any): Promise<string> {
  transport ??= nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === 'true', auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined });
  const info = await transport.sendMail({ from: env.SMTP_FROM, to: m.to, subject: m.subject, text: `${m.body}\n\n${m.action}: ${m.link}\n\n${SUPPORT()}`, html: emailHtml(m.subject, m.body, m.action, m.link, m.lang === 'bn' ? 1 : 0) });
  return String(info.messageId ?? '');
}
async function sendWhatsApp(m: any): Promise<string> {
  const r = await fetch(`https://graph.facebook.com/${env.WHATSAPP_API_VERSION || 'v20.0'}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    // Approved template with two body parameters: {{1}} the customer's name, {{2}} the message text.
    body: JSON.stringify({ messaging_product: 'whatsapp', to: m.to, type: 'template', template: { name: m.wa_template, language: { code: m.lang === 'bn' ? 'bn' : 'en' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: m.subject.slice(0, 60) }, { type: 'text', text: `${m.body} ${m.link}`.slice(0, 900) }] }] } }),
  });
  const json: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json?.error?.message ?? `WhatsApp API ${r.status}`);
  return String(json?.messages?.[0]?.id ?? '');
}

const MAX_ATTEMPTS = 5;
/** Sends what is due. Safe to call often and from several places: each message is claimed atomically first. */
export async function processOutbox(limit = 25) {
  const p = providers();
  const due = await find('comm_outbox', { status: { $in: ['pending', 'retry', 'not_configured'] }, next_attempt_at: { $lte: new Date() } }, { sort: { id: 1 }, limit });
  for (const m of due) {
    const configured = m.channel === 'email' ? p.email : p.whatsapp;
    if (!configured) { if (m.status !== 'not_configured') await updateWhere('comm_outbox', { id: m.id, status: m.status }, { status: 'not_configured', reason: `${m.channel} provider not configured` }); continue; }
    if (p.testMode && !p.testRecipients.includes(String(m.to).toLowerCase())) {
      await updateWhere('comm_outbox', { id: m.id, status: m.status }, { status: 'skipped', reason: 'Test mode: recipient is not a listed test recipient' });
      continue;
    }
    const claimed = await updateWhere('comm_outbox', { id: m.id, status: m.status }, { status: 'processing' }, { $inc: { attempts: 1 } });
    if (!claimed) continue;
    try {
      const providerId = m.channel === 'email' ? await sendEmail(m) : await sendWhatsApp(m);
      await updateWhere('comm_outbox', { id: m.id }, { status: 'sent', sent_at: new Date(), provider_id: providerId, last_error: null, test: p.testMode });
    } catch (e) {
      const attempts = claimed.attempts;
      await updateWhere('comm_outbox', { id: m.id }, { status: attempts >= MAX_ATTEMPTS ? 'failed' : 'retry', last_error: String((e as Error).message).slice(0, 500), next_attempt_at: new Date(Date.now() + 2 ** attempts * 60_000) });
    }
  }
}

/** Admin "retry now" for a failed / waiting message. */
export async function retryMessage(id: number) {
  return updateWhere('comm_outbox', { id, status: { $in: ['failed', 'retry', 'not_configured'] } }, { status: 'pending', next_attempt_at: new Date(), last_error: null, attempts: 0 });
}

export async function commsStatus() {
  const p = providers();
  const last = async (status: string) => (await one('comm_outbox', { status }, { sort: { sent_at: -1, id: -1 }, projection: { sent_at: 1, created_at: 1, channel: 1, last_error: 1 } })) ?? null;
  return {
    email: { configured: p.email, from: p.email ? env.SMTP_FROM : null, host: p.email ? env.SMTP_HOST : null },
    whatsapp: { configured: p.whatsapp, phone_number_id: p.whatsapp ? `…${String(env.WHATSAPP_PHONE_NUMBER_ID).slice(-4)}` : null, webhook_secret: p.webhook },
    test_mode: p.testMode, test_recipients: p.testRecipients.length,
    counts: Object.fromEntries(await Promise.all(['pending', 'processing', 'sent', 'delivered', 'failed', 'retry', 'not_configured', 'skipped'].map(async (s) => [s, await count('comm_outbox', { status: s })]))),
    last_sent: await last('sent'), last_failed: await last('failed'),
    events: COMM_EVENTS.length,
  };
}

/** Meta WhatsApp webhook: verification (GET) and delivery receipts (POST, signed with the app secret). */
export async function whatsappWebhook(req: Request, res: Response) {
  if (req.method === 'GET') {
    const ok = env.WHATSAPP_VERIFY_TOKEN && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === env.WHATSAPP_VERIFY_TOKEN;
    return ok ? res.status(200).send(String(req.query['hub.challenge'] ?? '')) : res.sendStatus(403);
  }
  const secret = env.WHATSAPP_APP_SECRET;
  const sig = String(req.headers['x-hub-signature-256'] ?? '');
  const raw: Buffer = (req as any).rawBody ?? Buffer.from('');
  const expected = secret ? 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex') : '';
  if (!secret || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.sendStatus(401);
  const statuses = (req.body?.entry ?? []).flatMap((e: any) => e.changes ?? []).flatMap((c: any) => c.value?.statuses ?? []);
  const out = await col('comm_outbox');
  for (const s of statuses) {
    const map: Record<string, string> = { delivered: 'delivered', read: 'delivered', failed: 'failed', sent: 'sent' };
    if (map[s.status]) await out.updateOne({ provider_id: String(s.id), channel: 'whatsapp' }, { $set: { status: map[s.status], ...(s.status === 'delivered' || s.status === 'read' ? { delivered_at: new Date() } : {}), ...(s.status === 'failed' ? { last_error: JSON.stringify(s.errors ?? []).slice(0, 500) } : {}) } });
  }
  res.sendStatus(200);
}
