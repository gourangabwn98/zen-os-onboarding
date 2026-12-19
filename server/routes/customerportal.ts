/**
 * Customer Portal API (/api/c/...) and the staff endpoints that manage customer accounts.
 *
 * Security model
 *  - Customers have their own accounts (customer_accounts), cookie (ezx_customer) and sessions (customer_sessions).
 *    An employee session never works here and a customer session never reaches employee routes.
 *  - Every query is pinned to req.account.customer_id from the session. IDs in URLs are only looked up
 *    together with that customer id, so another customer's record answers "not found".
 *  - Customers only see: documents marked visibility "customer", quotations that were sent to them, issued invoices,
 *    payments recorded by staff (verified), their own tickets without internal notes. No internal notes, costs or other customers.
 *  - Accounts are created only from single-use invitations that expire in 7 days (only the SHA-256 of the token is stored).
 */
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import { randomBytes, randomUUID } from 'node:crypto';
import { attach, col, count, find, insert, one, update, updateWhere } from '../db';
import { AppError, activity, audit, bad, conflict, customerFor, forbidden, h, idOf, limiter, need, notFound, notify, optText, pick, text, today, usersWithRole } from '../lib';
import { DUMMY, assertStrong, clearFailures, failed, hashPassword, setCookie, sha, throttle, tokenOf, verifyPassword } from '../auth';
import { config } from '../config';
import { sniff, storage } from '../storage';
import { emit, prefsFor, waNumber } from '../comms';
import { createInvoiceOrder, paymentsProblem } from '../payments';
import { PAID_STATES } from '../../shared/payments';
import { workflowState } from '../workflow';
import { invoiceView } from './finance';
import { invoicePdf, quotationPdf, sendPdf } from './documents';
import { taskProgress } from './projects';
import { containsCredential, PRIORITY, TICKET_CATEGORY, labelOf, type L } from '../../shared/core';
import { REQ_SECTIONS, allErrors, cleanReq, type ReqData } from '../../shared/customerreq';
import { CUSTOMER_STAGES, DOC_CATEGORIES, KNOWLEDGE_BASE } from '../../shared/customerportal';

export const customerPortal = Router();
export const customerAdmin = Router();
const COOKIE = 'ezx_customer';
const payLimit = limiter('payments', () => Number(process.env.CHECKOUT_LIMIT || 10), 10 * 60_000);
const HOURS = 24 * 7;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 } });

interface Account { id: number; customer_id: number; email: string; name: string; phone: string | null; role: 'owner' | 'member'; language: 'en' | 'bn'; active: boolean }
declare global { namespace Express { interface Request { account: Account } } }
const accountView = (a: Account, c: any) => ({ id: a.id, email: a.email, name: a.name, phone: a.phone, role: a.role, language: a.language ?? 'en', customer: { id: c.id, business_name: c.business_name, restaurant_name: c.restaurant_name } });
const unauth = () => new AppError(401, 'unauthenticated', ['Please sign in.', 'অনুগ্রহ করে sign in করুন।']);

/** The signed-in customer, if any (the public checkout works without one). */
export async function customerSession(req: Request): Promise<{ account: Account; customer: any } | null> {
  const token = tokenOf(req, COOKIE);
  const s = token && (await one('customer_sessions', { token_hash: sha(token), expires_at: { $gt: new Date() } }));
  const account = s ? await one('customer_accounts', { id: s.account_id, active: true }) : undefined;
  const customer = account && (await one('customers', { id: account.customer_id }));
  return customer ? { account: account as Account, customer } : null;
}
/** Customer session check for every /c route except sign-in and activation. */
const requireCustomer: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const session = await customerSession(req);
    if (!session) return next(unauth());
    req.account = session.account;
    if (containsCredential(req.body)) return next(bad('Do not type passwords, OTPs, PINs, keys or card numbers here.', 'এখানে password, OTP, PIN, key বা card নম্বর লিখবেন না।'));
    next();
  } catch (e) { next(e); }
};
const cid = (req: Request) => req.account.customer_id;
const caudit = (req: Request, action: string, entityType: string, entityId: number | null, detail?: unknown) =>
  insert('audit_logs', { user_id: null, customer_account_id: req.account?.id ?? null, customer_id: req.account?.customer_id ?? null, action, entity_type: entityType, entity_id: entityId, detail: detail ?? null, ip: req.ip ?? null });

async function startSession(res: Response, accountId: number, req: Request) {
  const token = randomBytes(32).toString('base64url');
  await (await col('customer_sessions')).insertOne({ token_hash: sha(token), account_id: accountId, created_at: new Date(), expires_at: new Date(Date.now() + HOURS * 3600_000), ip: req.ip, user_agent: String(req.headers['user-agent'] ?? '').slice(0, 300) });
  setCookie(res, COOKIE, token, HOURS * 3600);
}

/* ================= sign-in, activation, session ================= */
customerPortal.post('/c/auth/login', h(async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const key = `c|${req.ip}|${email}`;
  throttle(key);
  const a = await one('customer_accounts', { email });
  const ok = await verifyPassword(String(req.body?.password ?? '').slice(0, 200), a?.password_hash ?? DUMMY);
  if (!a || !ok || !a.active) {
    failed(key);
    await insert('audit_logs', { user_id: null, customer_account_id: a?.id ?? null, action: 'customer.login_failed', entity_type: 'customer_account', entity_id: a?.id ?? null, detail: null, ip: req.ip });
    throw new AppError(401, 'bad_login', ['Email or password is not correct.', 'Email বা password সঠিক নয়।']);
  }
  clearFailures(key);
  await startSession(res, a.id, req);
  await (await col('customer_accounts')).updateOne({ id: a.id }, { $set: { last_login_at: new Date() } });
  req.account = a as Account;
  await caudit(req, 'customer.login', 'customer_account', a.id);
  return accountView(a as Account, await one('customers', { id: a.customer_id }));
}));

/** Look at an invitation before activating (shows the business name, never the token). */
customerPortal.get('/c/auth/invite', h(async (req) => {
  const inv = await one('customer_invites', { token_hash: sha(String(req.query.token ?? '')), used_at: null, expires_at: { $gt: new Date() } });
  if (!inv) throw bad('This invitation is not valid or has expired. Ask eZentix for a new one.', 'এই আমন্ত্রণ সঠিক নয় বা মেয়াদ শেষ। eZentix-এর কাছে নতুন চান।');
  const c = await one('customers', { id: inv.customer_id });
  return { email: inv.email, name: inv.name, business: c?.business_name ?? c?.restaurant_name };
}));

customerPortal.post('/c/auth/activate', h(async (req, res) => {
  assertStrong(req.body?.password);
  throttle(`act|${req.ip}`);
  // Single use, atomically: the invite is marked used in the same step that checks it is unused and unexpired.
  const inv = await updateWhere('customer_invites', { token_hash: sha(String(req.body?.token ?? '')), used_at: null, expires_at: { $gt: new Date() } }, { used_at: new Date() });
  if (!inv) { failed(`act|${req.ip}`); throw bad('This invitation is not valid or has expired. Ask eZentix for a new one.', 'এই আমন্ত্রণ সঠিক নয় বা মেয়াদ শেষ। eZentix-এর কাছে নতুন চান।'); }
  const name = optText(req.body?.name, 200) ?? inv.name;
  let a = await one('customer_accounts', { email: inv.email });
  if (a && a.customer_id !== inv.customer_id) throw conflict('This email already has an account for another business. Use a different email.', 'এই email অন্য ব্যবসার account-এ আছে। অন্য email দিন।');
  if (a) a = await update('customer_accounts', a.id, { password_hash: await hashPassword(req.body.password), name, active: true, updated_at: new Date() });
  else a = await insert('customer_accounts', { customer_id: inv.customer_id, email: inv.email, name, phone: inv.phone ?? null, role: inv.role ?? 'owner', language: req.body?.language === 'bn' ? 'bn' : 'en',
    password_hash: await hashPassword(req.body.password), active: true, invited_by: inv.created_by, created_at: new Date(), updated_at: new Date(), last_login_at: null });
  await startSession(res, a.id, req);
  req.account = a as Account;
  await caudit(req, 'customer.activated', 'customer_account', a.id);
  await activity(inv.customer_id, 'portal', `Customer portal account activated: ${a.email}`, null);
  await emit('account_activated', inv.customer_id, { name }, `account_activated:${a.id}`);
  return accountView(a as Account, await one('customers', { id: a.customer_id }));
}));

customerPortal.use('/c', (req, res, next) => (['/auth/login', '/auth/activate', '/auth/invite'].includes(req.path) ? next('router') : requireCustomer(req, res, next)));
customerPortal.use('/c', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

customerPortal.get('/c/auth/me', h(async (req) => accountView(req.account, await one('customers', { id: cid(req) }))));
customerPortal.post('/c/auth/logout', h(async (req, res) => {
  await (await col('customer_sessions')).deleteOne({ token_hash: sha(tokenOf(req, COOKIE) ?? '') });
  setCookie(res, COOKIE, '', 0);
  await caudit(req, 'customer.logout', 'customer_account', req.account.id);
  return { ok: true };
}));
customerPortal.post('/c/auth/change-password', h(async (req) => {
  assertStrong(req.body?.password);
  const a = await one('customer_accounts', { id: req.account.id });
  if (!(await verifyPassword(String(req.body?.current ?? ''), a!.password_hash))) throw bad('Current password is not correct.', 'এখনকার password সঠিক নয়।');
  await (await col('customer_accounts')).updateOne({ id: a!.id }, { $set: { password_hash: await hashPassword(req.body.password), updated_at: new Date() } });
  await (await col('customer_sessions')).deleteMany({ account_id: a!.id, token_hash: { $ne: sha(tokenOf(req, COOKIE) ?? '') } }); // signs out other devices
  await caudit(req, 'customer.password_changed', 'customer_account', a!.id);
  return { ok: true };
}));
customerPortal.post('/c/auth/logout-everywhere', h(async (req, res) => {
  await (await col('customer_sessions')).deleteMany({ account_id: req.account.id });
  setCookie(res, COOKIE, '', 0);
  await caudit(req, 'customer.sessions_revoked', 'customer_account', req.account.id);
  return { ok: true };
}));
customerPortal.put('/c/me/language', h(async (req) => {
  const language = req.body?.language === 'bn' ? 'bn' : 'en';
  await (await col('customer_accounts')).updateOne({ id: req.account.id }, { $set: { language } });
  return { ok: true, language };
}));

/* ================= dashboard and project ================= */
async function projectSummary(customerId: number) {
  const c = await one('customers', { id: customerId });
  const w = await workflowState(c);
  const project = (await find('projects', { customer_id: customerId, stage: { $ne: 'cancelled' } }, { sort: { id: -1 }, limit: 1 }))[0] ?? null;
  const milestones = project ? (await find('milestones', { project_id: project.id }, { sort: { id: 1 } })).map((m) => ({ id: m.id, title: m.title, due: m.due, done: m.done })) : [];
  const pct = project ? (await taskProgress([project.id]))(project.id) : 0;
  const stages = CUSTOMER_STAGES.map((s, i) => ({ ...s, done: w.stages[i].done, current: w.current === i + 1 }));
  const overall = Math.round((100 * stages.filter((s) => s.done).length) / stages.length);
  return { customer: c, stages, current: w.current, overall, project: project && { id: project.id, code: project.code, name: project.name, stage: project.stage, target_date: project.target_date, task_progress: pct, links: project.links ?? [], delivered_at: project.delivered_at }, milestones };
}
/** What is waiting for the customer, and what is waiting for eZentix. Derived from real records only. */
async function pendingActions(customerId: number) {
  const out: { key: string; title: L; path: string; who: 'customer' | 'team' }[] = [];
  const r = await one('customer_requirements', { customer_id: customerId });
  if (!r || r.status === 'draft') out.push({ key: 'requirements', title: ['Complete your requirements', 'আপনার চাহিদা পূরণ করুন'], path: '/requirements', who: 'customer' });
  if (r?.status === 'changes_requested') out.push({ key: 'requirements', title: ['Add the information our team asked for', 'দল যে তথ্য চেয়েছে তা যোগ করুন'], path: '/requirements', who: 'customer' });
  if (r?.status === 'submitted') out.push({ key: 'req_review', title: ['eZentix is reviewing your requirements', 'eZentix আপনার চাহিদা দেখছে'], path: '/requirements', who: 'team' });
  for (const q of await find('quotations', { customer_id: customerId, superseded: false, status: { $in: ['sent', 'viewed', 'negotiation'] } }, { projection: { id: 1, number: 1 } }))
    if (!(await one('customer_approvals', { customer_id: customerId, entity_type: 'quotation', entity_id: q.id }))) out.push({ key: `q${q.id}`, title: [`Review quotation ${q.number}`, `Quotation ${q.number} দেখুন`], path: '/proposals', who: 'customer' });
  for (const d of await find('crds', { customer_id: customerId, status: 'customer_review' }, { projection: { id: 1, version: 1 } }))
    out.push({ key: `crd${d.id}`, title: [`Review requirement specification v${d.version}`, `চাহিদার specification v${d.version} দেখুন`], path: '/proposals', who: 'customer' });
  const due = (await invoiceView(await find('invoices', { customer_id: customerId, status: 'issued' }))).filter((i) => i.outstanding > 0);
  for (const i of due) out.push({ key: `inv${i.id}`, title: [`Pay invoice ${i.number}`, `Invoice ${i.number}-এর টাকা দিন`], path: '/billing', who: 'customer' });
  for (const t of await find('tickets', { customer_id: customerId, status: 'waiting_customer' }, { projection: { id: 1, title: 1 } }))
    out.push({ key: `t${t.id}`, title: [`Reply to ticket #${t.id}`, `Ticket #${t.id}-এ উত্তর দিন`], path: `/support/${t.id}`, who: 'customer' });
  return out;
}

customerPortal.get('/c/dashboard', h(async (req) => {
  const s = await projectSummary(cid(req));
  const invoices = await invoiceView(await find('invoices', { customer_id: cid(req), status: 'issued' }));
  const outstanding = invoices.reduce((a, i) => a + i.outstanding, 0);
  return {
    business: s.customer.business_name || s.customer.restaurant_name, stages: s.stages, current: s.current, overall: s.overall, project: s.project,
    milestones: s.milestones, pending: await pendingActions(cid(req)),
    payment: { invoices: invoices.length, outstanding, status: !invoices.length ? 'none' : outstanding <= 0 ? 'paid' : invoices.some((i) => i.payment_status === 'overdue') ? 'overdue' : 'due' },
    tickets: { open: await count('tickets', { customer_id: cid(req), status: { $nin: ['resolved', 'closed'] } }) },
    documents: await count('attachments', { customer_id: cid(req), visibility: 'customer' }),
    announcements: (await find('customer_notifications', { account_id: req.account.id }, { sort: { id: -1 }, limit: 5 })),
  };
}));
customerPortal.get('/c/project', h(async (req) => projectSummary(cid(req)).then(({ customer, ...rest }) => rest)));

/* ================= requirements workspace ================= */
async function reqDoc(customerId: number) {
  return (await one('customer_requirements', { customer_id: customerId })) ?? { customer_id: customerId, status: 'draft', rev: 0, data: {}, version: 0, review_note: null };
}
customerPortal.get('/c/requirements', h(async (req) => {
  const r = await reqDoc(cid(req));
  const versions = await find('customer_requirement_versions', { customer_id: cid(req) }, { sort: { version: -1 }, projection: { version: 1, submitted_at: 1, submitted_by_name: 1 } });
  const uploads = await find('attachments', { customer_id: cid(req), visibility: 'customer', category: { $in: ['design', 'requirement'] } }, { sort: { id: -1 }, projection: { id: 1, filename: 1, mime: 1, category: 1, uploaded_at: 1 } });
  return { status: r.status, rev: r.rev, data: r.data, version: r.version, review_note: r.review_note, updated_at: r.updated_at ?? null, submitted_at: r.submitted_at ?? null, versions, uploads, errors: allErrors(cleanReq(r.data)) };
}));
/** Draft save (auto-save). Uses a revision number so two devices cannot silently overwrite each other. */
customerPortal.put('/c/requirements', h(async (req) => {
  const r = await reqDoc(cid(req));
  if (r.status === 'submitted' || r.status === 'approved') throw conflict('Your requirements are with our team. Ask us if you need to change something.', 'আপনার চাহিদা আমাদের দলের কাছে আছে। কিছু বদলাতে হলে জানান।');
  if (Number(req.body?.rev) !== r.rev) throw conflict('These requirements were changed on another device. Reload to see the latest version.', 'অন্য device-এ চাহিদা বদলানো হয়েছে। সর্বশেষ দেখতে reload করুন।', { reason: 'stale', rev: r.rev });
  const data = cleanReq(req.body?.data);
  const c = await col('customer_requirements');
  const res = await c.findOneAndUpdate({ customer_id: cid(req), rev: r.rev }, { $set: { data, status: r.status === 'changes_requested' ? 'changes_requested' : 'draft', updated_at: new Date(), updated_by_account: req.account.id }, $inc: { rev: 1 }, $setOnInsert: { customer_id: cid(req), version: 0 } }, { upsert: true, returnDocument: 'after' }).catch((e) => { if (e?.code === 11000) return null; throw e; });
  if (!res) throw conflict('These requirements were changed on another device. Reload to see the latest version.', 'অন্য device-এ চাহিদা বদলানো হয়েছে। সর্বশেষ দেখতে reload করুন।', { reason: 'stale' });
  return { ok: true, rev: (res as any).rev, saved_at: new Date(), errors: allErrors(data) };
}));
customerPortal.post('/c/requirements/submit', h(async (req) => {
  const r = await reqDoc(cid(req));
  if (!['draft', 'changes_requested'].includes(r.status)) throw conflict('Already submitted.', 'আগেই জমা হয়েছে।');
  if (Number(req.body?.rev) !== r.rev) throw conflict('These requirements were changed on another device. Reload first.', 'অন্য device-এ বদলানো হয়েছে। আগে reload করুন।', { reason: 'stale', rev: r.rev });
  const data = cleanReq(r.data);
  const errors = allErrors(data);
  if (Object.keys(errors).length) throw bad('Some required answers are missing.', 'কিছু দরকারি উত্তর বাকি।', { errors });
  const version = (r.version ?? 0) + 1;
  const done = await updateWhere('customer_requirements', { customer_id: cid(req), rev: r.rev }, { status: 'submitted', version, submitted_at: new Date(), review_note: null }, { $inc: { rev: 1 } });
  if (!done) throw conflict('Changed on another device. Reload first.', 'অন্য device-এ বদলানো হয়েছে। আগে reload করুন।', { reason: 'stale' });
  await insert('customer_requirement_versions', { customer_id: cid(req), version, data, submitted_at: new Date(), submitted_by: req.account.id, submitted_by_name: req.account.name });
  await caudit(req, 'customer.requirements_submitted', 'customer', cid(req), { version });
  await activity(cid(req), 'requirements', `Customer submitted requirements (version ${version}) through the portal`, null);
  const c = await one('customers', { id: cid(req) });
  await notify([c?.assigned_to, ...(await usersWithRole('super_admin', 'admin'))], 'customer_requirements', [`Requirements submitted by ${c?.restaurant_name} (v${version})`, `${c?.restaurant_name} চাহিদা জমা দিয়েছেন (v${version})`], `/customers/${cid(req)}`);
  await emit('requirements_submitted', cid(req), { reference: version }, `requirements_submitted:${cid(req)}:${version}`);
  return { ok: true, version };
}));

/* ================= documents ================= */
customerPortal.get('/c/documents', h(async (req) => {
  const files = await find('attachments', { customer_id: cid(req), visibility: 'customer' }, { sort: { id: -1 }, projection: { id: 1, filename: 1, mime: 1, size: 1, category: 1, version: 1, uploaded_at: 1, uploaded_by: 1, uploaded_by_account: 1, title: 1, approval: 1 } });
  const withNames = await attach(await attach(files, 'users', 'uploaded_by', 'name', 'staff_name'), 'customer_accounts', 'uploaded_by_account', 'name', 'customer_name');
  return { categories: DOC_CATEGORIES, files: withNames.map(({ uploaded_by, uploaded_by_account, ...f }) => ({ ...f, uploaded_by_name: f.staff_name ? `eZentix · ${f.staff_name}` : f.customer_name })) };
}));
customerPortal.post('/c/uploads', upload.single('file'), h(async (req) => {
  const category = pick<string>(req.body?.category ?? 'other', DOC_CATEGORIES.filter((c) => c[2]).map((c) => [c[0], c[1]] as const), 'category');
  if (!req.file?.size) throw bad('Choose a file.', 'একটি file বেছে নিন।');
  const filename = Buffer.from(req.file.originalname, 'latin1').toString('utf8').replace(/[\\/\x00-\x1f"]/g, '_').slice(-150);
  const mime = sniff(req.file.buffer, filename);
  if (!mime) throw bad('Allowed files: PDF, PNG, JPG, WEBP, DOCX, XLSX, TXT, CSV.', 'শুধু PDF, PNG, JPG, WEBP, DOCX, XLSX, TXT, CSV।');
  if (mime.startsWith('text/') && containsCredential(req.file.buffer.toString('utf8'))) throw bad('This file seems to contain passwords, PINs or card numbers.', 'এই file-এ password, PIN বা card নম্বর আছে বলে মনে হচ্ছে।');
  const key = `${cid(req)}/${randomUUID()}`;
  await storage.put(key, req.file.buffer, mime);
  const prev = await count('attachments', { customer_id: cid(req), filename, category });
  const a = await insert('attachments', { customer_id: cid(req), entity_type: 'customer_upload', entity_id: cid(req), filename, mime, size: req.file.size, storage_key: key, uploaded_by: null, uploaded_by_account: req.account.id, category, visibility: 'customer', version: prev + 1, title: optText(req.body?.title, 200) });
  await caudit(req, 'customer.upload', 'attachment', a.id, { category, filename });
  await activity(cid(req), 'file', `Customer uploaded: ${filename}`, null);
  return { id: a.id, filename, version: a.version };
}));
customerPortal.get('/c/files/:id', h(async (req, res) => {
  const a = await one('attachments', { id: idOf(req.params.id), customer_id: cid(req), visibility: 'customer' });
  if (!a) throw notFound();
  const data = await storage.get(a.storage_key);
  await caudit(req, 'customer.download', 'attachment', a.id);
  const inline = req.query.inline === '1' && String(a.mime).startsWith('image/');
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.filename)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(data);
}));

/* ================= proposals, quotations, specification ================= */
const SHOWN_QUOTE = ['sent', 'viewed', 'negotiation', 'accepted', 'rejected', 'expired'];
customerPortal.get('/c/proposals', h(async (req) => {
  const quotes = await find('quotations', { customer_id: cid(req), status: { $in: SHOWN_QUOTE } }, { sort: { id: -1 }, projection: { id: 1, number: 1, version: 1, title: 1, status: 1, total: 1, valid_until: 1, superseded: 1, sent_at: 1, items: 1, milestones: 1, timeline: 1, delivery_date: 1, support_terms: 1, exclusions: 1 } });
  const responses = await find('customer_approvals', { customer_id: cid(req) }, { sort: { id: -1 } });
  const crds = await find('crds', { customer_id: cid(req), status: { $in: ['customer_review', 'approved', 'superseded'] } }, { sort: { version: -1 }, projection: { id: 1, version: 1, status: 1, approved_at: 1, 'content.project_title': 1, 'content.solution': 1, 'content.exclusions': 1 } });
  return {
    quotations: quotes.map((q) => ({ ...q, response: responses.find((r) => r.entity_type === 'quotation' && r.entity_id === q.id) ?? null })),
    specifications: crds.map((d) => ({ ...d, response: responses.find((r) => r.entity_type === 'crd' && r.entity_id === d.id) ?? null })),
  };
}));
customerPortal.get('/c/quotations/:id/pdf', h(async (req, res) => {
  const q = await one('quotations', { id: idOf(req.params.id), customer_id: cid(req), status: { $in: SHOWN_QUOTE } });
  if (!q) throw notFound();
  if (q.status === 'sent') await update('quotations', q.id, { status: 'viewed' });
  await caudit(req, 'customer.document_view', 'quotation', q.id);
  sendPdf(res, `${q.number}-v${q.version}`, await quotationPdf(q, await one('customers', { id: cid(req) }), req.query.lang));
}));
/**
 * The customer's response is recorded with who and when. It does not by itself make the quotation "accepted":
 * eZentix still records the signed agreement, so nothing here claims to be a legally binding signature.
 */
customerPortal.post('/c/:type(quotations|specifications)/:id/respond', h(async (req) => {
  const isQuote = req.params.type === 'quotations';
  const decision = pick<'approve' | 'reject' | 'revise'>(req.body?.decision, [['approve', ['Approve', '']], ['reject', ['Reject', '']], ['revise', ['Request changes', '']]], 'decision');
  const note = decision === 'approve' ? optText(req.body?.note, 2000) : text(req.body?.note, 'What should change', 'কী বদলাতে হবে', 2000);
  const row = isQuote
    ? await one('quotations', { id: idOf(req.params.id), customer_id: cid(req), superseded: false, status: { $in: ['sent', 'viewed', 'negotiation'] } })
    : await one('crds', { id: idOf(req.params.id), customer_id: cid(req), status: 'customer_review' });
  if (!row) throw notFound();
  const type = isQuote ? 'quotation' : 'crd';
  try {
    await insert('customer_approvals', { customer_id: cid(req), entity_type: type, entity_id: row.id, decision, note, account_id: req.account.id, account_name: req.account.name, account_email: req.account.email, ip: req.ip, created_at: new Date() });
  } catch (e: any) { if (e?.code === 11000) throw conflict('You already responded to this version.', 'এই version-এ আগেই উত্তর দিয়েছেন।'); throw e; }
  if (isQuote && decision !== 'approve') await update('quotations', row.id, { status: 'negotiation' });
  const c = await one('customers', { id: cid(req) });
  const label = isQuote ? `${row.number} v${row.version}` : `CRD v${row.version}`;
  await activity(cid(req), 'customer_response', `Customer ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'asked to revise'} ${label} in the portal (${req.account.name})${note ? `: ${note}` : ''}`, null);
  await caudit(req, `customer.${type}_${decision}`, type, row.id, { note });
  await notify([c?.assigned_to, ...(await usersWithRole('super_admin', 'admin', 'pm'))], 'customer_response', [`${c?.restaurant_name}: ${decision} ${label}`, `${c?.restaurant_name}: ${label} — ${decision}`], `/customers/${cid(req)}`);
  if (isQuote) await emit(decision === 'approve' ? 'quotation_approved' : 'proposal_revision', cid(req), { reference: label }, `quote_response:${row.id}:${decision}`);
  return { ok: true };
}));

/* ================= billing ================= */
customerPortal.get('/c/billing', h(async (req) => {
  const invoices = await invoiceView(await find('invoices', { customer_id: cid(req), status: { $in: ['issued', 'cancelled'] } }, { sort: { id: -1 } }));
  const payments = await find('payments', { customer_id: cid(req), $or: [{ invoice_id: { $in: invoices.map((i) => i.id) } }, { order_id: { $ne: null } }, { refund_id: { $ne: null } }] }, { sort: { paid_on: -1 }, projection: { id: 1, invoice_id: 1, amount: 1, currency: 1, method: 1, reference: 1, paid_on: 1 } });
  const orders = await find('orders', { customer_id: cid(req), kind: 'product', status: { $in: PAID_STATES } }, { sort: { id: -1 }, limit: 100, projection: { id: 1, number: 1, title: 1, title_bn: 1, amount: 1, status: 1, paid_at: 1, transaction_id: 1, refunded_paise: 1 } });
  return {
    online: !(await paymentsProblem()), orders,
    invoices: invoices.map(({ created_by, updated_by, notes, cancel_reason, ...i }) => ({ ...i, payments: payments.filter((p) => p.invoice_id === i.id) })),
    receipts: payments.map((p) => ({ ...p, number: invoices.find((i) => i.id === p.invoice_id)?.number ?? 'Online order', verified: true })),
    note: ['Payments appear here only after they are verified by PhonePe or by our finance team. A screenshot is not a payment confirmation.', 'PhonePe বা আমাদের finance দল যাচাই করার পরেই payment এখানে দেখা যায়। Screenshot payment-এর প্রমাণ নয়।'],
  };
}));
/** Opens a PhonePe checkout for what is still owed on the customer's own issued invoice. The amount comes from our records. */
customerPortal.post('/c/invoices/:id/pay', payLimit, h(async (req) => {
  const inv = await one('invoices', { id: idOf(req.params.id), customer_id: cid(req), status: 'issued' });
  if (!inv) throw notFound();
  const { outstanding } = (await invoiceView([inv]))[0];
  if (outstanding <= 0) throw conflict('This invoice is already paid.', 'এই invoice-এর টাকা আগেই দেওয়া হয়েছে।');
  const c = await one('customers', { id: cid(req) });
  const o = await createInvoiceOrder(inv, outstanding, { name: req.account.name, email: req.account.email, phone: waNumber(req.account.phone) ?? waNumber(c.phone) ?? '', account_id: req.account.id }, req.account.language ?? 'en', req.ip);
  await caudit(req, 'customer.invoice_pay', 'invoice', inv.id, { order: o.number });
  return { token: o.access_token, redirect_url: o.redirect_url };
}));
customerPortal.get('/c/invoices/:id/pdf', h(async (req, res) => {
  const inv = await one('invoices', { id: idOf(req.params.id), customer_id: cid(req), status: { $in: ['issued', 'cancelled'] } });
  if (!inv) throw notFound();
  await caudit(req, 'customer.document_view', 'invoice', inv.id);
  sendPdf(res, inv.number, await invoicePdf(inv, await one('customers', { id: cid(req) }), req.query.lang));
}));

/* ================= support ================= */
const ticketView = async (t: any) => ({ id: t.id, title: t.title, description: t.description, category: t.category, priority: t.priority, status: t.status, resolution: t.resolution, created_at: t.created_at, updated_at: t.updated_at, resolved_at: t.resolved_at });
customerPortal.get('/c/tickets', h(async (req) => Promise.all((await find('tickets', { customer_id: cid(req) }, { sort: { id: -1 }, limit: 100 })).map(ticketView))));
customerPortal.post('/c/tickets', h(async (req) => {
  const t = await insert('tickets', { customer_id: cid(req), title: text(req.body?.title, 'Title', 'শিরোনাম', 200), description: text(req.body?.description, 'Description', 'বিবরণ', 5000),
    category: pick(req.body?.category, TICKET_CATEGORY, 'category'), priority: pick(req.body?.priority ?? 'medium', PRIORITY, 'priority'), status: 'open', created_by: null, created_by_account: req.account.id, updated_by: null, source: 'customer_portal' });
  await insert('ticket_messages', { ticket_id: t.id, customer_id: cid(req), body: t.description, internal: false, account_id: req.account.id, user_id: null, author: req.account.name, created_at: new Date() });
  await activity(cid(req), 'ticket', `Support ticket #${t.id} raised in the portal: ${t.title}`, null);
  await caudit(req, 'customer.ticket_create', 'ticket', t.id);
  await notify(await usersWithRole('support', 'super_admin'), 'ticket_new', [`New ticket from a customer: ${t.title}`, `গ্রাহকের নতুন ticket: ${t.title}`], `/tickets/${t.id}`);
  await emit('ticket_created', cid(req), { reference: t.id, detail: t.title }, `ticket_created:${t.id}`);
  return { id: t.id };
}));
async function ownTicket(req: Request) {
  const t = await one('tickets', { id: idOf(req.params.id), customer_id: cid(req) });
  if (!t) throw notFound();
  return t;
}
customerPortal.get('/c/tickets/:id', h(async (req) => {
  const t = await ownTicket(req);
  // Internal staff notes are never sent to the customer.
  const messages = await find('ticket_messages', { ticket_id: t.id, internal: { $ne: true } }, { sort: { id: 1 }, projection: { id: 1, body: 1, author: 1, user_id: 1, account_id: 1, created_at: 1 } });
  const files = await find('attachments', { customer_id: cid(req), entity_type: 'ticket', entity_id: t.id, visibility: 'customer' }, { projection: { id: 1, filename: 1, mime: 1 } });
  return { ...(await ticketView(t)), can_reopen: t.status === 'resolved', messages: messages.map((m) => ({ ...m, from: m.user_id ? 'team' : 'you' })), files };
}));
customerPortal.post('/c/tickets/:id/messages', h(async (req) => {
  const t = await ownTicket(req);
  if (t.status === 'closed') throw conflict('This ticket is closed. Open a new one.', 'এই ticket বন্ধ। নতুন ticket খুলুন।');
  await insert('ticket_messages', { ticket_id: t.id, customer_id: cid(req), body: text(req.body?.body, 'Message', 'বার্তা', 5000), internal: false, account_id: req.account.id, user_id: null, author: req.account.name, created_at: new Date() });
  if (t.status === 'waiting_customer') await update('tickets', t.id, { status: 'in_progress', updated_at: new Date() });
  await caudit(req, 'customer.ticket_reply', 'ticket', t.id);
  await notify([t.assigned_to ?? null, ...(t.assigned_to ? [] : await usersWithRole('support'))], 'ticket_reply', [`Customer replied on ticket #${t.id}`, `Ticket #${t.id}-এ গ্রাহক উত্তর দিয়েছেন`], `/tickets/${t.id}`);
  return { ok: true };
}));
customerPortal.post('/c/tickets/:id/attachments', upload.single('file'), h(async (req) => {
  const t = await ownTicket(req);
  if (!req.file?.size) throw bad('Choose a file.', 'একটি file বেছে নিন।');
  const filename = Buffer.from(req.file.originalname, 'latin1').toString('utf8').replace(/[\\/\x00-\x1f"]/g, '_').slice(-150);
  const mime = sniff(req.file.buffer, filename);
  if (!mime) throw bad('Allowed files: PDF, PNG, JPG, WEBP, DOCX, XLSX, TXT, CSV.', 'শুধু PDF, PNG, JPG, WEBP, DOCX, XLSX, TXT, CSV।');
  const key = `${cid(req)}/${randomUUID()}`;
  await storage.put(key, req.file.buffer, mime);
  const a = await insert('attachments', { customer_id: cid(req), entity_type: 'ticket', entity_id: t.id, filename, mime, size: req.file.size, storage_key: key, uploaded_by: null, uploaded_by_account: req.account.id, category: 'support', visibility: 'customer' });
  await caudit(req, 'customer.upload', 'attachment', a.id, { ticket: t.id });
  return { id: a.id };
}));
customerPortal.post('/c/tickets/:id/reopen', h(async (req) => {
  const t = await ownTicket(req);
  if (!(await updateWhere('tickets', { id: t.id, customer_id: cid(req), status: 'resolved' }, { status: 'in_progress', resolved_at: null, updated_at: new Date() }))) throw conflict('Only a resolved ticket can be reopened.', 'শুধু সমাধান হওয়া ticket আবার খোলা যায়।');
  await insert('ticket_messages', { ticket_id: t.id, customer_id: cid(req), body: text(req.body?.reason, 'Why are you reopening it', 'কেন আবার খুলছেন', 2000), internal: false, account_id: req.account.id, user_id: null, author: req.account.name, created_at: new Date() });
  await caudit(req, 'customer.ticket_reopen', 'ticket', t.id);
  await notify([t.assigned_to ?? null, ...(await usersWithRole('support'))], 'ticket_reopened', [`Ticket #${t.id} reopened by the customer`, `গ্রাহক ticket #${t.id} আবার খুলেছেন`], `/tickets/${t.id}`);
  return { ok: true };
}));
customerPortal.post('/c/feedback', h(async (req) => {
  const rating = Math.round(Number(req.body?.rating));
  if (!(rating >= 1 && rating <= 5)) throw bad('Choose 1 to 5 stars.', '১ থেকে ৫ star বেছে নিন।');
  await insert('feedback', { customer_id: cid(req), rating, comment: optText(req.body?.comment, 2000), new_requirement: false, recorded_by: null, account_id: req.account.id, source: 'customer_portal' });
  await caudit(req, 'customer.feedback', 'customer', cid(req), { rating });
  return { ok: true };
}));
customerPortal.get('/c/kb', h(async () => KNOWLEDGE_BASE));

/* ================= notifications, profile, users, preferences ================= */
customerPortal.get('/c/notifications', h(async (req) => ({
  unread: await count('customer_notifications', { account_id: req.account.id, read_at: null }),
  rows: await find('customer_notifications', { account_id: req.account.id }, { sort: { id: -1 }, limit: 50 }),
})));
customerPortal.post('/c/notifications/read', h(async (req) => {
  await (await col('customer_notifications')).updateMany({ account_id: req.account.id, read_at: null }, { $set: { read_at: new Date() } });
  return { ok: true };
}));
const PROFILE_KEYS = ['contact_person', 'phone', 'email', 'address', 'city', 'business_type'] as const;
customerPortal.get('/c/profile', h(async (req) => {
  const c = await one('customers', { id: cid(req) });
  const prefs = await prefsFor(cid(req));
  return { business_name: c.business_name, restaurant_name: c.restaurant_name, ...Object.fromEntries(PROFILE_KEYS.map((k) => [k, c[k] ?? null])),
    preferences: { email_enabled: prefs.email_enabled !== false, whatsapp_consent: !!prefs.whatsapp_consent, whatsapp_number_valid: !!waNumber(c.phone) } };
}));
customerPortal.put('/c/profile', h(async (req) => {
  const c = await one('customers', { id: cid(req) });
  const b = req.body ?? {};
  const patch: Record<string, unknown> = {};
  if (b.contact_person !== undefined) patch.contact_person = text(b.contact_person, 'Contact person', 'যোগাযোগের ব্যক্তি', 200);
  if (b.phone !== undefined) { const p = text(b.phone, 'Phone', 'Phone', 20); if (!/^\+?[0-9 ()-]{7,18}$/.test(p)) throw bad('Phone is not valid.', 'Phone সঠিক নয়।'); patch.phone = p; patch.phone_norm = p.replace(/\D/g, '').slice(-10); }
  if (b.email !== undefined) { const e = optText(b.email, 200); if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw bad('Email is not valid.', 'Email সঠিক নয়।'); patch.email = e; }
  for (const k of ['address', 'city', 'business_type']) if (b[k] !== undefined) patch[k] = optText(b[k], 500);
  const changed = Object.keys(patch).filter((k) => k !== 'phone_norm' && String(patch[k] ?? '') !== String(c[k] ?? ''));
  if (!changed.length) return { ok: true };
  await update('customers', c.id, { ...patch, updated_at: new Date() });
  await activity(c.id, 'updated', `Customer updated contact details in the portal: ${changed.join(', ')}`, null);
  await caudit(req, 'customer.profile_update', 'customer', c.id, Object.fromEntries(changed.map((k) => [k, { from: c[k] ?? null, to: patch[k] }])));
  return { ok: true };
}));
/** Opt-in / opt-out. WhatsApp needs an explicit opt-in, recorded with who and when. */
customerPortal.put('/c/preferences', h(async (req) => {
  const set: Record<string, unknown> = { customer_id: cid(req), updated_at: new Date() };
  if (typeof req.body?.email_enabled === 'boolean') set.email_enabled = req.body.email_enabled;
  if (typeof req.body?.whatsapp_consent === 'boolean') { set.whatsapp_consent = req.body.whatsapp_consent; set.whatsapp_consent_at = new Date(); set.whatsapp_consent_by = `customer:${req.account.email}`; }
  await (await col('comm_prefs')).updateOne({ customer_id: cid(req) }, { $set: set }, { upsert: true });
  await caudit(req, 'customer.preferences', 'customer', cid(req), set);
  return { ok: true };
}));
customerPortal.get('/c/users', h(async (req) => ({
  users: await find('customer_accounts', { customer_id: cid(req) }, { sort: { id: 1 }, projection: { id: 1, name: 1, email: 1, role: 1, active: 1, last_login_at: 1 } }),
  invites: await find('customer_invites', { customer_id: cid(req), used_at: null, expires_at: { $gt: new Date() } }, { projection: { id: 1, email: 1, name: 1, expires_at: 1 } }),
  can_manage: req.account.role === 'owner',
})));
customerPortal.post('/c/users/invite', h(async (req) => {
  if (req.account.role !== 'owner') throw forbidden();
  const { link } = await createInvite(cid(req), req.body, { account: req.account.id }, 'member');
  await caudit(req, 'customer.user_invited', 'customer', cid(req), { email: String(req.body?.email ?? '').toLowerCase() });
  return { ok: true, link };
}));
customerPortal.post('/c/users/:id/active', h(async (req) => {
  if (req.account.role !== 'owner') throw forbidden();
  const id = idOf(req.params.id);
  if (id === req.account.id) throw bad('You cannot deactivate yourself.', 'নিজেকে বন্ধ করা যায় না।');
  const a = await updateWhere('customer_accounts', { id, customer_id: cid(req) }, { active: req.body?.active === true });
  if (!a) throw notFound();
  if (req.body?.active !== true) await (await col('customer_sessions')).deleteMany({ account_id: id });
  await caudit(req, 'customer.user_active', 'customer_account', id, { active: req.body?.active === true });
  return { ok: true };
}));

/* ================= invitations (staff and customer owners) ================= */
async function createInvite(customerId: number, b: any, by: { user?: number; account?: number }, role: 'owner' | 'member') {
  const email = String(b?.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Email is not valid.', 'Email সঠিক নয়।');
  const existing = await one('customer_accounts', { email });
  if (existing && existing.customer_id !== customerId) throw conflict('This email already belongs to another business’s account.', 'এই email অন্য ব্যবসার account-এ আছে।');
  const name = text(b?.name, 'Name', 'নাম', 200);
  const token = randomBytes(24).toString('base64url');
  await (await col('customer_invites')).updateMany({ customer_id: customerId, email, used_at: null }, { $set: { used_at: new Date(), replaced: true } });
  const inv = await insert('customer_invites', { customer_id: customerId, email, name, phone: optText(b?.phone, 20), role, token_hash: sha(token), expires_at: new Date(Date.now() + 7 * 86400_000), used_at: null, created_by: by.user ?? null, created_by_account: by.account ?? null, created_at: new Date() });
  const link = `${config.publicUrl}/customer/activate?token=${token}`;
  await emit('portal_invitation', customerId, { name, link }, `portal_invitation:${inv.id}`);
  return { link, id: inv.id };
}

/** Staff: invite a customer contact to the portal. The link is shown once; only its hash is stored. */
customerAdmin.post('/customers/:id/portal/invite', need('customers.edit'), h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const r = await createInvite(c.id, req.body, { user: req.user.id }, req.body?.role === 'member' ? 'member' : 'owner');
  await audit(req, 'portal.invite', 'customer', c.id, { email: String(req.body?.email).toLowerCase() });
  await activity(c.id, 'portal', `Customer portal invitation created for ${String(req.body?.email).toLowerCase()}`, req.user.id);
  return { ok: true, link: r.link, expires_in_days: 7 };
}));
customerAdmin.get('/customers/:id/portal', h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const r = await one('customer_requirements', { customer_id: c.id });
  return {
    accounts: await find('customer_accounts', { customer_id: c.id }, { projection: { id: 1, name: 1, email: 1, phone: 1, role: 1, active: 1, last_login_at: 1, created_at: 1 } }),
    invites: await find('customer_invites', { customer_id: c.id, used_at: null, expires_at: { $gt: new Date() } }, { projection: { id: 1, email: 1, name: 1, expires_at: 1, created_at: 1 } }),
    requirements: r ? { status: r.status, version: r.version, data: r.data, review_note: r.review_note, submitted_at: r.submitted_at ?? null } : null,
    versions: await find('customer_requirement_versions', { customer_id: c.id }, { sort: { version: -1 }, projection: { version: 1, submitted_at: 1, submitted_by_name: 1, data: 1 } }),
    responses: await find('customer_approvals', { customer_id: c.id }, { sort: { id: -1 } }),
    preferences: await prefsFor(c.id),
    messages: await find('comm_outbox', { customer_id: c.id }, { sort: { id: -1 }, limit: 100, projection: { body: 0 } }),
  };
}));
customerAdmin.post('/customer-accounts/:id/active', need('customers.edit'), h(async (req) => {
  const a = await one('customer_accounts', { id: idOf(req.params.id) });
  if (!a) throw notFound();
  await customerFor(req.user, a.customer_id);
  await update('customer_accounts', a.id, { active: req.body?.active === true });
  if (req.body?.active !== true) await (await col('customer_sessions')).deleteMany({ account_id: a.id });
  await audit(req, 'portal.account_active', 'customer_account', a.id, { active: req.body?.active === true });
  return { ok: true };
}));
customerAdmin.post('/customers/:id/requirements/review', need('customers.edit'), h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const action = pick<'approve' | 'request_changes'>(req.body?.action, [['approve', ['Approve', '']], ['request_changes', ['Request changes', '']]], 'action');
  const note = action === 'approve' ? optText(req.body?.note, 2000) : text(req.body?.note, 'What is needed', 'কী দরকার', 2000);
  const r = await updateWhere('customer_requirements', { customer_id: c.id, status: 'submitted' }, { status: action === 'approve' ? 'approved' : 'changes_requested', review_note: note, reviewed_by: req.user.id, reviewed_at: new Date() }, { $inc: { rev: 1 } });
  if (!r) throw conflict('There is no submitted requirement waiting for review.', 'Review-র অপেক্ষায় কোনো জমা দেওয়া চাহিদা নেই।');
  await audit(req, 'portal.requirements_review', 'customer', c.id, { action, note, version: r.version });
  await activity(c.id, 'requirements', `Portal requirements v${r.version}: ${action === 'approve' ? 'approved' : 'more information requested'}${note ? ` — ${note}` : ''}`, req.user.id);
  await emit(action === 'approve' ? 'requirements_approved' : 'requirements_changes', c.id, { detail: note ?? '', reference: r.version }, `requirements_review:${c.id}:${r.version}:${action}`);
  return { ok: true };
}));
/** Share an internal file with the customer (or stop sharing), with a category. */
customerAdmin.post('/attachments/:id/share', need('customers.edit'), h(async (req) => {
  const a = await one('attachments', { id: idOf(req.params.id) });
  if (!a) throw notFound();
  await customerFor(req.user, a.customer_id);
  if (['quotation', 'agreement', 'invoice'].includes(a.entity_type) && !req.user.perms.has('quotation.view')) throw forbidden();
  const visibility = req.body?.visibility === 'customer' ? 'customer' : 'internal';
  const category = pick<string>(req.body?.category ?? a.category ?? 'other', DOC_CATEGORIES.map((c) => [c[0], c[1]] as const), 'category');
  await update('attachments', a.id, { visibility, category, shared_by: req.user.id, shared_at: new Date() });
  await audit(req, 'document.share', 'attachment', a.id, { visibility, category });
  return { ok: true };
}));
customerAdmin.put('/customers/:id/comm-prefs', need('customers.edit'), h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const set: Record<string, unknown> = { customer_id: c.id, updated_at: new Date() };
  if (typeof req.body?.email_enabled === 'boolean') set.email_enabled = req.body.email_enabled;
  if (typeof req.body?.whatsapp_consent === 'boolean') {
    if (req.body.whatsapp_consent && !optText(req.body?.consent_note, 300)) throw bad('Write how the customer gave WhatsApp consent (e.g. “signed form on 12 Dec”).', 'গ্রাহক কীভাবে WhatsApp-এ সম্মতি দিয়েছেন লিখুন।');
    Object.assign(set, { whatsapp_consent: req.body.whatsapp_consent, whatsapp_consent_at: new Date(), whatsapp_consent_by: `staff:${req.user.id}`, whatsapp_consent_note: optText(req.body?.consent_note, 300) });
  }
  if (req.body?.language === 'en' || req.body?.language === 'bn') set.language = req.body.language;
  await (await col('comm_prefs')).updateOne({ customer_id: c.id }, { $set: set }, { upsert: true });
  await audit(req, 'comms.preferences', 'customer', c.id, set);
  return { ok: true };
}));
/** Staff reply on a ticket (internal notes stay internal). */
customerAdmin.post('/tickets/:id/messages', need('ticket.manage'), h(async (req) => {
  const t = await one('tickets', { id: idOf(req.params.id) });
  if (!t) throw notFound();
  await customerFor(req.user, t.customer_id);
  const internal = req.body?.internal === true;
  const body = text(req.body?.body, 'Message', 'বার্তা', 5000);
  await insert('ticket_messages', { ticket_id: t.id, customer_id: t.customer_id, body, internal, user_id: req.user.id, account_id: null, author: req.user.name, created_at: new Date() });
  await audit(req, 'ticket.message', 'ticket', t.id, { internal });
  if (!internal) await emit('ticket_updated', t.customer_id, { reference: t.id, detail: body.slice(0, 200) }, `ticket_msg:${t.id}:${Date.now()}`);
  return { ok: true };
}));
export { today };
