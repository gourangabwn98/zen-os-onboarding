/** Errors, request helpers, access rules, audit, activity, notifications and numbering. */
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { attach, col, find, insert, nextSeq, one } from './db';
export { attach };
import { containsCredential, validate, type Field, type L } from '../shared/core';

export class AppError extends Error {
  constructor(public status: number, public code: string, public text: L, public details?: unknown) { super(text[0]); }
}
export const bad = (en: string, bn: string, details?: unknown) => new AppError(422, 'invalid', [en, bn], details);
export const forbidden = () => new AppError(403, 'forbidden', ['You do not have permission to do this.', 'এই কাজের অনুমতি আপনার নেই।']);
export const notFound = () => new AppError(404, 'not_found', ['Record not found.', 'Record পাওয়া যায়নি।']);
export const conflict = (en: string, bn: string, details?: unknown) => new AppError(409, 'conflict', [en, bn], details);

export interface User { id: number; email: string; name: string; role: string; active: boolean; must_change_password: boolean; language?: 'en' | 'bn'; onboarded_at?: Date | null; perms: Set<string> }
declare global { namespace Express { interface Request { user: User } } }

export const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res, next: NextFunction) => {
  fn(req, res).then((out) => { if (out !== undefined && !res.headersSent) res.json(out); }).catch(next);
};
export const need = (...perms: string[]): RequestHandler & { perms: string[] } =>
  Object.assign<RequestHandler, { perms: string[] }>((req, _res, next) => (perms.some((p) => req.user.perms.has(p)) ? next() : next(forbidden())), { perms });
export const can = (u: User, p: string) => u.perms.has(p);
export const idOf = (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0 || n > 2 ** 31 - 1) throw notFound(); return n; };

export function check(fields: readonly Field[], input: any, opts: { partial?: boolean } = {}) {
  const { data, errors } = validate(fields, input, opts);
  if (Object.keys(errors).length) throw bad('Some fields are missing or not valid.', 'কিছু তথ্য বাকি বা সঠিক নয়।', errors);
  return data;
}
export function text(v: unknown, en: string, bn: string, max = 5000): string {
  if (typeof v !== 'string' || !v.trim()) throw bad(`${en} is required.`, `${bn} দিতে হবে।`);
  if (v.length > max) throw bad(`${en} is too long.`, `${bn} অনেক বড়।`);
  return v.trim();
}
export const optText = (v: unknown, max = 5000): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
export function pick<T extends string>(v: unknown, allowed: readonly (readonly [string, L])[], en: string): T {
  if (!allowed.some((a) => a[0] === v)) throw bad(`Choose a valid ${en}.`, `সঠিক ${en} বেছে নিন।`);
  return v as T;
}
export function num(v: unknown, en: string, { min = 0, max = 1e10 } = {}) {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${en} is not a valid number.`, `${en} সঠিক সংখ্যা নয়।`);
  return n;
}

/** Blocks passwords, OTPs, PINs, keys and card numbers in any request body. */
export const noCredentials: RequestHandler = (req, _res, next) => {
  if (req.path.startsWith('/auth/') || req.path.startsWith('/users')) return next();
  if (containsCredential(req.body))
    return next(bad('Do not record passwords, OTPs, PINs, keys or card numbers here.', 'এখানে password, OTP, PIN, key বা card নম্বর লিখবেন না।'));
  next();
};

/** Makes user text safe to use inside a MongoDB regular-expression search. */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------- customer visibility ---------- */
/** Customer ids this user may see, or null when they may see all: the current owner and the delivery team. */
export async function visibleIds(u: User): Promise<number[] | null> {
  if (can(u, 'customers.view_all')) return null;
  const owned = (await find('customers', { assigned_to: u.id }, { projection: { id: 1 } })).map((c) => c.id);
  const team = (await find('customer_team', { user_id: u.id }, { projection: { customer_id: 1 } })).map((t) => t.customer_id);
  return [...new Set([...owned, ...team])];
}
/** A MongoDB filter limiting `field` (a customer id) to what this user may see. The original creator is NOT included. */
export async function visibleFilter(u: User, field = 'customer_id'): Promise<Record<string, unknown>> {
  const ids = await visibleIds(u);
  return ids === null ? {} : { [field]: { $in: ids } };
}
export async function customerFor(u: User, id: unknown, _lock = false) {
  const cid = idOf(id);
  const c = await one('customers', { id: cid });
  if (!c) throw notFound();
  if (!can(u, 'customers.view_all') && c.assigned_to !== u.id && !(await one('customer_team', { customer_id: cid, user_id: u.id })))
    throw notFound(); // same answer for "missing" and "not yours"
  return c;
}
export async function addToTeam(customerId: number, ...userIds: (number | null | undefined)[]) {
  const team = await col('customer_team');
  for (const id of userIds) if (id) await team.updateOne({ customer_id: customerId, user_id: id }, { $setOnInsert: { customer_id: customerId, user_id: id } }, { upsert: true });
}
export async function activeUser(id: unknown, roles?: string[]) {
  const u = await one('users', { id: idOf(id), active: true }, { projection: { id: 1, name: 1, role: 1 } });
  if (!u || (roles && !roles.includes(u.role))) throw bad('Choose an active employee with a suitable role.', 'উপযুক্ত role-এর সক্রিয় কর্মী বেছে নিন।');
  return u;
}

/* ---------- history ---------- */
/** Append-only: nothing in the code updates or deletes audit_logs. */
export async function audit(req: Request | null, action: string, entityType: string, entityId: number | null, detail?: unknown) {
  await insert('audit_logs', { user_id: req?.user?.id ?? null, customer_account_id: (req as any)?.account?.id ?? null, action, entity_type: entityType, entity_id: entityId, detail: detail === undefined ? null : detail, ip: req?.ip ?? null });
}
export async function activity(customerId: number, type: string, summary: string, userId: number | null) {
  await insert('activities', { customer_id: customerId, type, summary: summary.slice(0, 500), user_id: userId });
}
export async function notify(userIds: (number | null | undefined)[], kind: string, msg: L, link: string, dedupe?: string) {
  for (const id of new Set(userIds.filter(Boolean))) {
    try { await insert('notifications', { user_id: id, kind, message_en: msg[0], message_bn: msg[1], link, dedupe: dedupe ?? null }); }
    catch (e: any) { if (e?.code !== 11000) throw e; } // already notified (same dedupe key)
  }
}
export async function usersWithRole(...roles: string[]): Promise<number[]> {
  return (await find('users', { active: true, role: { $in: roles } }, { projection: { id: 1 } })).map((r) => r.id);
}
export async function nextNumber(prefix: string) {
  const year = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 4);
  const n = await nextSeq(`${prefix}-${year}`);
  return `${prefix}-${year}-${String(n).padStart(3, '0')}`;
}
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export async function attachmentFor(customerId: number, id: unknown, required: boolean): Promise<number | null> {
  if (id === undefined || id === null || id === '') {
    if (required) throw bad('Attach the signed document or written confirmation first.', 'আগে স্বাক্ষরিত document বা লিখিত নিশ্চিতকরণ যুক্ত করুন।');
    return null;
  }
  const a = await one('attachments', { id: idOf(id), customer_id: customerId });
  if (!a) throw bad('The attached file does not belong to this customer.', 'যুক্ত করা file এই গ্রাহকের নয়।');
  return a.id;
}

/** A small per-address limiter for public endpoints (in memory, per server instance). */
export function limiter(name: string, max: () => number, windowMs: number): RequestHandler {
  const hits = new Map<string, { n: number; reset: number }>();
  return (req, _res, next) => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    let r = hits.get(req.ip!);
    if (!r || r.reset < now) hits.set(req.ip!, (r = { n: 0, reset: now + windowMs }));
    if (++r.n > max()) return next(new AppError(429, 'too_many', [`Too many requests (${name}). Please wait a few minutes.`, 'অনেক বেশি অনুরোধ। কয়েক মিনিট পরে চেষ্টা করুন।']));
    next();
  };
}

/* ---------- switches an administrator can change without a redeploy ---------- */
export interface AppSettings { email_enabled: boolean; whatsapp_enabled: boolean; payments_enabled: boolean }
export async function settings(): Promise<AppSettings> {
  const s = await one('app_settings', { key: 'main' });
  return { email_enabled: s?.email_enabled !== false, whatsapp_enabled: s?.whatsapp_enabled !== false, payments_enabled: s?.payments_enabled !== false };
}
export async function saveSettings(patch: Partial<AppSettings>, userId: number) {
  await (await col('app_settings')).updateOne({ key: 'main' }, { $set: { ...patch, updated_by: userId, updated_at: new Date() } }, { upsert: true });
}
