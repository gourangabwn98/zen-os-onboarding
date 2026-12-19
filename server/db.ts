/**
 * MongoDB data layer for the one shared backend (Admin Panel, Salesman Portal, Customer Portal).
 *
 * Conventions kept from the earlier SQL design so URLs, APIs and screens did not change:
 *  - every record has a whole-number `id` (from an atomic counter) and MongoDB's own `_id` is never sent out;
 *  - calendar dates are 'YYYY-MM-DD' strings, moments are Date objects, money is a number;
 *  - defaults that the SQL schema used to fill in are applied here on insert (DEFAULTS).
 *
 * Transactions: the MongoDB on this machine is a standalone server (no replica set), and MongoDB only offers
 * multi-document transactions on replica sets. tx() therefore runs its function directly. Safety comes from
 * single-document atomic updates, conditional ("compare-and-set") updates, unique indexes and atomic counters.
 */
import { MongoClient, type Db, type Filter, type Document, type Sort } from 'mongodb';
import { AsyncLocalStorage } from 'node:async_hooks';
import { config } from './config';

export const client = new MongoClient(config.mongoUrl, { serverSelectionTimeoutMS: 8000, maxPoolSize: 20 });
let database: Db | null = null;
let connecting: Promise<Db> | null = null;
export async function connect(): Promise<Db> {
  if (database) return database;
  connecting ??= client.connect().then((c) => (database = c.db(config.mongoDb)));
  return connecting;
}
export async function disconnect() { await client.close(); database = null; connecting = null; }
/** Same name as before so callers that ended the SQL pool keep working. */
export const pool = { end: disconnect };
export const getDb = () => connect();
export async function col<T extends Document = any>(name: string) { return (await connect()).collection<T>(name); }

/* ---------- defaults that the SQL schema used to apply ---------- */
const now = () => new Date();
const DEFAULTS: Record<string, () => Record<string, unknown>> = {
  users: () => ({ active: true, must_change_password: true, language: 'en', designation: null, department: null, phone: null, employee_code: null, created_at: now(), updated_at: now() }),
  customers: () => ({ status: 'new', is_customer: false, converted_at: null, cycle: 1, android_requested: false, android_status: 'not_assessed', android_note: null, status_reason: null, followup_date: null, created_at: now(), updated_at: now() }),
  activities: () => ({ created_at: now() }),
  followups: () => ({ done_at: null, done_by: null, outcome: null, note: null, created_at: now() }),
  visits: () => ({ status: 'draft', data: {}, steps: {}, version: 1, reference: null, review_status: 'not_submitted', review_note: null, reviewed_by: null, reviewed_at: null, submitted_at: null, created_at: now(), updated_at: now() }),
  requirements: () => ({ need: 'required', priority: null, feasibility: 'not_assessed', complexity: null, extra_cost: 'unknown', approval_status: 'pending', responsible_team: null, assess_note: null, active: true, created_at: now(), updated_at: now() }),
  printers: () => ({ compatibility: 'pending_validation', test_note: null, tested_by: null, tested_at: null, active: true }),
  crds: () => ({ status: 'draft', note: null, confirmation: null, approved_at: null, created_at: now(), updated_at: now() }),
  quotations: () => ({ version: 1, status: 'draft', discount: 0, tax_rate: 0, superseded: false, sent_at: null, accepted_at: null, acceptance_note: null, created_at: now(), updated_at: now() }),
  attachments: () => ({ label: null, visibility: 'internal', category: 'other', version: 1, uploaded_at: now() }),
  agreements: () => ({ status: 'pending_approval', note: null, created_at: now() }),
  approvals: () => ({ decision: 'pending', decided_by: null, decided_at: null, comments: null, attachment_id: null, previous_status: null, new_status: null, requested_at: now() }),
  projects: () => ({ stage: 'not_started', held_from: null, pm_id: null, tl_id: null, developer_id: null, target_date: null, handover: {}, handover_at: null, notes: null, delivery: {}, delivered_at: null, created_at: now(), updated_at: now() }),
  milestones: () => ({ done: false, due: null }),
  tasks: () => ({ parent_id: null, requirement_id: null, depends_on: null, assignee_id: null, due: null, priority: 'medium', status: 'todo', blocked_reason: null, completed_at: null, created_at: now(), updated_at: now() }),
  comments: () => ({ task_id: null, created_at: now() }),
  change_requests: () => ({ status: 'raised', scope_note: null, feasibility_note: null, cost_impact: null, days_impact: null, developer_id: null, requirement_id: null, history: [], created_at: now(), updated_at: now() }),
  test_cases: () => ({ actual: null, result: 'not_run', severity: 'medium', tested_by: null, tested_at: null, created_at: now() }),
  defects: () => ({ description: null, test_case_id: null, status: 'open', created_at: now(), updated_at: now() }),
  demos: () => ({ created_at: now() }),
  acceptances: () => ({ attachment_id: null, note: null, created_at: now() }),
  invoices: () => ({ discount: 0, tax_rate: 0, status: 'draft', notes: null, cancel_reason: null, project_id: null, created_at: now(), updated_at: now() }),
  payments: () => ({ reference: null, created_at: now() }),
  products: () => ({ name_bn: null, description_en: null, description_bn: null, kind: 'service', gst_rate: 0, hsn: null, active: true, deleted_at: null, created_at: now(), updated_at: now() }),
  orders: () => ({ customer_id: null, invoice_id: null, product_id: null, transaction_id: null, phonepe_order_id: null, payment_method: null, attempts: [], checks: 0, refunded_paise: 0, refund_reserved_paise: 0, paid_at: null, fulfilled_at: null, created_at: now(), updated_at: now() }),
  refunds: () => ({ state: 'pending', refund_id: null, error: null, checks: 0, created_at: now(), updated_at: now() }),
  tickets: () => ({ project_id: null, assigned_to: null, due_date: null, status: 'open', resolution: null, customer_feedback: null, rating: null, resolved_at: null, created_at: now(), updated_at: now() }),
  feedback: () => ({ comment: null, created_at: now() }),
  notifications: () => ({ read_at: null, dedupe: null, created_at: now() }),
  audit_logs: () => ({ created_at: now() }),
  customer_assignments: () => ({ reason: null, created_at: now() }),
};

/* ---------- helpers ---------- */
const strip = <T,>(doc: any): T => { if (!doc) return doc; const { _id, ...rest } = doc; return rest as T; };
const defined = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined));
const NO_ID = { projection: { _id: 0 } } as const;

/** Next whole number for a sequence (atomic). */
export async function nextSeq(name: string): Promise<number> {
  const r = await (await col('counters')).findOneAndUpdate({ _id: name } as any, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' });
  return (r as any).value as number;
}
export async function insert<T = any>(table: string, row: Record<string, unknown>): Promise<T> {
  const doc: any = { ...(DEFAULTS[table]?.() ?? {}), ...defined(row) };
  if (doc.id === undefined) doc.id = await nextSeq(`id:${table}`);
  await (await col(table)).insertOne(doc);
  return strip<T>(doc);
}
export async function update<T = any>(table: string, id: number, patch: Record<string, unknown>): Promise<T> {
  const set = defined(patch);
  const c = await col(table);
  const r = Object.keys(set).length ? await c.findOneAndUpdate({ id }, { $set: set }, { returnDocument: 'after', ...NO_ID }) : await c.findOne({ id }, NO_ID);
  return r as T;
}
/** Update only if the filter still matches (e.g. same version / same status). Returns the new doc or null. */
export async function updateWhere<T = any>(table: string, filter: Filter<any>, patch: Record<string, unknown>, extra: Record<string, unknown> = {}): Promise<T | null> {
  return (await (await col(table)).findOneAndUpdate(filter, { $set: defined(patch), ...extra }, { returnDocument: 'after', ...NO_ID })) as T | null;
}
export async function one<T = any>(table: string, filter: Filter<any>, opts: { sort?: Sort; projection?: Document } = {}): Promise<T | undefined> {
  const r = await (await col(table)).findOne(filter, { sort: opts.sort, projection: { _id: 0, ...(opts.projection ?? {}) } });
  return (r ?? undefined) as T | undefined;
}
export async function find<T = any>(table: string, filter: Filter<any> = {}, opts: { sort?: Sort; limit?: number; skip?: number; projection?: Document } = {}): Promise<T[]> {
  let cur = (await col(table)).find(filter, { projection: { _id: 0, ...(opts.projection ?? {}) } });
  if (opts.sort) cur = cur.sort(opts.sort);
  if (opts.skip) cur = cur.skip(opts.skip);
  if (opts.limit) cur = cur.limit(opts.limit);
  return (await cur.toArray()) as T[];
}
export async function count(table: string, filter: Filter<any> = {}) { return (await col(table)).countDocuments(filter); }
/**
 * Counts per value of `field` in one query (instead of one count per value). Same numbers as
 * count(table, { ...filter, [field]: value }) for each value; values with no match are absent (read them as 0).
 */
export async function countBy(table: string, field: string, filter: Filter<any> = {}): Promise<Map<unknown, number>> {
  const rows = await (await col(table)).aggregate([{ $match: filter }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]).toArray();
  return new Map(rows.map((r) => [r._id, r.n as number]));
}
export async function byId<T = any>(table: string, id: unknown): Promise<T | undefined> { return one<T>(table, { id: Number(id) }); }
export async function distinct(table: string, field: string, filter: Filter<any> = {}) { return (await col(table)).distinct(field, filter); }

/** Adds display names, e.g. attach(rows, 'users', 'assigned_to', 'name', 'assigned_name'). */
export async function attach<R extends Record<string, any>>(rows: R[], table: string, key: string, field: string, as: string): Promise<R[]> {
  const ids = [...new Set(rows.map((r) => r[key]).filter((v) => v !== null && v !== undefined))];
  if (!ids.length) return rows.map((r) => ({ ...r, [as]: null }));
  const map = new Map((await find(table, { id: { $in: ids } }, { projection: { id: 1, [field]: 1 } })).map((x: any) => [x.id, x[field]]));
  return rows.map((r) => ({ ...r, [as]: map.get(r[key]) ?? null }));
}
export const userName = async (id: number | null | undefined) => (id ? (await one('users', { id }, { projection: { name: 1 } }))?.name : undefined);

/** Kept for call sites written for SQL transactions; see the note at the top of this file. */
const current = new AsyncLocalStorage<true>();
export async function tx<T>(fn: () => Promise<T>): Promise<T> { return current.getStore() ? fn() : current.run(true, fn); }
/** JSON columns are native documents in MongoDB; kept so callers need not change. */
export const json = <T,>(v: T): T => v;

/** Calendar day in India for a moment (what `timestamp::date` gave in SQL with the session in Asia/Kolkata). */
export const istDay = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : null);
/** Start of an India calendar day as a Date (for range queries on Date fields). */
export const istStart = (day: string) => new Date(`${day}T00:00:00+05:30`);
export const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
