/** Leads, customers, follow-ups, field visits, requirements and hardware. */
import { Router, type Request } from 'express';
import { attach, col, count, find, insert, json, one, tx, update, updateWhere, userName } from '../db';
import { activeUser, activity, addToTeam, audit, bad, can, check, conflict, customerFor, forbidden, h, idOf, need, nextNumber, notFound, notify, num, optText, pick, text, today, usersWithRole, visibleFilter, type User } from '../lib';
import { ANDROID_STATUS, COMPLEXITY, CUSTOMER_FIELDS, CUSTOM_REQ_FIELDS, EXTRA_COST, FEASIBILITY, LEAD_STATUS, MODULES, MODULE_FIELDS, PRINTER_COMPAT, PRINTER_FIELDS, REQ_APPROVAL, VISIT_SECTIONS, labelOf, validate, visitProblems, isDate, type VisitData } from '../../shared/core';
import { workflowState } from '../workflow';
import { PORTAL_PARTS } from '../../shared/salesportal';

export const crm = Router();
const phoneNorm = (p: unknown) => String(p ?? '').replace(/\D/g, '').slice(-10);
const INT_FIELDS = ['outlets', 'daily_orders'];
export const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactI = (s: string) => new RegExp(`^${escapeRx(s)}$`, 'i');

async function duplicates(data: Record<string, any>, exceptId = 0) {
  const phones = [phoneNorm(data.phone), phoneNorm(data.phone2)].filter((p) => p.length >= 7);
  const or: any[] = [{ phone_norm: { $in: phones } }];
  if (data.email) or.push({ email: exactI(data.email) });
  if (data.restaurant_name && data.city) or.push({ restaurant_name: exactI(data.restaurant_name), city: exactI(data.city) });
  const rows = await find('customers', { id: { $ne: exceptId }, $or: or }, { limit: 5, projection: { id: 1, restaurant_name: 1, city: 1, assigned_to: 1 } });
  return (await attach(rows, 'users', 'assigned_to', 'name', 'assigned_name')).map(({ assigned_to, ...r }) => r);
}
function cleanCustomer(input: any, partial: boolean) {
  const data: any = check(CUSTOMER_FIELDS, input, { partial });
  for (const k of INT_FIELDS) if (data[k] != null) data[k] = Math.round(data[k]);
  if (data.phone) data.phone_norm = phoneNorm(data.phone);
  return data;
}

crm.get('/customers', h(async (req) => {
  const match: any = { ...(await visibleFilter(req.user, 'id')) };
  const s = String(req.query.search ?? '').trim().slice(0, 100);
  if (s) { const rx = new RegExp(escapeRx(s), 'i'); match.$or = ['restaurant_name', 'business_name', 'owner_name', 'phone', 'city'].map((k) => ({ [k]: rx })); }
  if (req.query.status) match.status = String(req.query.status);
  if (req.query.assigned) match.assigned_to = idOf(req.query.assigned);
  if (req.query.kind === 'customer') match.is_customer = true;
  if (req.query.kind === 'lead') match.is_customer = false;
  const sort = ({ newest: { id: -1 }, name: { _lname: 1, id: -1 }, followup: { _nofu: 1, followup_date: 1, id: -1 }, updated: { updated_at: -1, id: -1 } } as Record<string, any>)[String(req.query.sort ?? 'newest')] ?? { id: -1 };
  const page = Math.floor(num(req.query.page ?? 1, 'page', { min: 1, max: 1e6 }));
  // The computed sort keys are added only for the sorts that use them, so "newest" / "updated" can use an index
  // instead of computing fields for every customer first. Same order and page contents as before.
  const computed = '_lname' in sort || '_nofu' in sort;
  const [total, rows] = await Promise.all([count('customers', match), (await col('customers')).aggregate([
    { $match: match },
    ...(computed ? [{ $addFields: { _lname: { $toLower: '$restaurant_name' }, _nofu: { $cond: [{ $ifNull: ['$followup_date', false] }, 0, 1] } } }] : []),
    { $sort: sort }, { $skip: (page - 1) * 25 }, { $limit: 25 },
    { $project: { _id: 0, id: 1, restaurant_name: 1, business_name: 1, owner_name: 1, phone: 1, city: 1, status: 1, is_customer: 1, followup_date: 1, assigned_to: 1, created_at: 1 } },
  ]).toArray()]);
  return { rows: await attach(rows, 'users', 'assigned_to', 'name', 'assigned_name'), total, page, pageSize: 25 };
}));

crm.post('/customers', need('customers.create'), h(async (req) => tx(async () => {
  const data = cleanCustomer(req.body, false);
  const dups = await duplicates(data);
  if (dups.length && req.body.confirm_duplicate !== true) throw conflict('This may already be in the system. Check before adding.', 'এটি হয়তো আগেই আছে। যোগ করার আগে দেখে নিন।', { duplicates: dups });
  const assigned = req.body.assigned_to && can(req.user, 'customers.assign') ? (await activeUser(req.body.assigned_to)).id : req.user.id;
  const c = await insert('customers', { ...data, assigned_to: assigned, created_by: req.user.id, updated_by: req.user.id });
  await insert('customer_assignments', { customer_id: c.id, from_user: null, to_user: assigned, changed_by: req.user.id, reason: 'Created' });
  if (data.followup_date) await insert('followups', { customer_id: c.id, due_date: data.followup_date, assigned_to: assigned, note: 'First follow-up', created_by: req.user.id });
  await activity(c.id, 'lead_created', `Lead created (source: ${data.lead_source})`, req.user.id);
  await audit(req, 'customer.create', 'customer', c.id, dups.length ? { duplicate_override: dups.map((d) => d.id), reason: optText(req.body.duplicate_reason, 300) } : undefined);
  if (dups.length) {
    // Possible duplicate added on purpose: management is told so they can merge or reassign.
    const roles = (await find('role_permissions', { permission: 'sales.review' }, { projection: { role: 1 } })).map((r) => r.role);
    const reviewers = (await find('users', { active: true, role: { $in: roles }, id: { $ne: req.user.id } }, { projection: { id: 1 } })).map((x) => x.id);
    await notify(reviewers, 'duplicate_lead', [`Possible duplicate lead added by ${req.user.name}: ${c.restaurant_name}`, `${req.user.name} সম্ভাব্য একই Lead যোগ করেছেন: ${c.restaurant_name}`], `/customers/${c.id}`);
  }
  if (assigned !== req.user.id) await notify([assigned], 'lead_assigned', [`New lead assigned: ${c.restaurant_name}`, `নতুন Lead পেলেন: ${c.restaurant_name}`], `/customers/${c.id}`);
  return { id: c.id };
})));

crm.get('/customers/:id', h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const money = can(req.user, 'quotation.view');
  const of = (table: string, extra: any = {}, sort: any = { id: -1 }, projection?: any) => find(table, { customer_id: c.id, ...extra }, { sort, projection });
  const agreements = money ? await of('agreements') : [];
  const quoteNo = new Map((await find('quotations', { id: { $in: agreements.map((a) => a.quotation_id) } }, { projection: { id: 1, number: 1 } })).map((x) => [x.id, x.number]));
  const followups = (await attach(await of('followups'), 'users', 'assigned_to', 'name', 'assigned_name'))
    .sort((a, b) => (a.done_at ? 1 : 0) - (b.done_at ? 1 : 0) || String(a.due_date).localeCompare(String(b.due_date)));
  return {
    customer: { ...c, assigned_name: await userName(c.assigned_to), created_by_name: await userName(c.created_by) },
    workflow: await workflowState(c),
    visits: await attach(await of('visits', {}, { id: -1 }, { id: 1, status: 1, cycle: 1, created_at: 1, submitted_at: 1, employee_id: 1, reference: 1, review_status: 1 }), 'users', 'employee_id', 'name', 'employee_name'),
    requirements: await of('requirements', { active: true }, { cycle: -1, id: 1 }),
    printers: await attach(await of('printers', { active: true }, { id: 1 }), 'users', 'tested_by', 'name', 'tested_by_name'),
    crds: await of('crds', {}, { version: -1 }, { id: 1, version: 1, cycle: 1, status: 1, created_at: 1, approved_at: 1, note: 1 }),
    quotations: money ? await of('quotations', {}, { id: -1 }, { id: 1, number: 1, version: 1, title: 1, status: 1, total: 1, valid_until: 1, superseded: 1, cycle: 1 }) : [],
    agreements: agreements.map((a) => ({ ...a, quotation_number: quoteNo.get(a.quotation_id) })),
    projects: await of('projects', {}, { id: -1 }, { id: 1, code: 1, name: 1, stage: 1, cycle: 1, agreement_id: 1 }),
    followups,
    activities: await attach(await find('activities', { customer_id: c.id }, { sort: { id: -1 }, limit: 200, projection: { id: 1, type: 1, summary: 1, created_at: 1, user_id: 1 } }), 'users', 'user_id', 'name', 'user_name'),
    feedback: await of('feedback'),
    tickets: await of('tickets', {}, { id: -1 }, { id: 1, title: 1, status: 1, priority: 1 }),
    attachments: (await attach(await of('attachments', {}, { id: -1 }, { id: 1, filename: 1, entity_type: 1, entity_id: 1, size: 1, uploaded_at: 1, uploaded_by: 1, category: 1, visibility: 1, label: 1 }), 'users', 'uploaded_by', 'name', 'uploaded_by_name'))
      .filter((a: any) => money || can(req.user, 'invoice.view') || !['quotation', 'agreement', 'invoice'].includes(a.entity_type)),
  };
}));

crm.patch('/customers/:id', need('customers.edit'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  const data = cleanCustomer(req.body, true);
  for (const f of CUSTOMER_FIELDS) if (f.required && f.key in data && data[f.key] == null) throw bad(`${f.label[0]} is required.`, `${f.label[1]} দিতে হবে।`);
  if (!Object.keys(data).length) return { ok: true };
  await update('customers', c.id, { ...data, updated_at: new Date(), updated_by: req.user.id });
  const changed = Object.keys(data).filter((k) => k !== 'phone_norm' && String(data[k] ?? '') !== String(c[k] ?? ''));
  if (changed.length) {
    await activity(c.id, 'updated', `Details updated: ${changed.join(', ')}`, req.user.id);
    await audit(req, 'customer.update', 'customer', c.id, Object.fromEntries(changed.map((k) => [k, { from: c[k] ?? null, to: data[k] }])));
  }
  return { ok: true };
})));

crm.post('/customers/:id/status', need('customers.edit'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  const status = pick(req.body.status, LEAD_STATUS, 'status');
  const reason = optText(req.body.reason, 500);
  if (['lost', 'on_hold'].includes(status) && !reason) throw bad('Give a reason.', 'কারণ লিখুন।');
  if (status === 'won' && !(await one('quotations', { customer_id: c.id, cycle: c.cycle, status: 'accepted' })))
    throw bad('A lead can be Won only after a quotation is accepted.', 'Quotation গৃহীত হওয়ার পরেই Lead “Won” করা যায়।');
  await update('customers', c.id, { status, status_reason: reason, updated_at: new Date(), updated_by: req.user.id });
  await activity(c.id, 'status', `Status: ${labelOf(LEAD_STATUS, c.status)[0]} → ${labelOf(LEAD_STATUS, status)[0]}${reason ? ` (${reason})` : ''}`, req.user.id);
  await audit(req, 'customer.status', 'customer', c.id, { from: c.status, to: status, reason });
  return { ok: true };
})));

/** Lead → customer. History stays on the same record. */
export async function convert(customerId: number, userId: number) {
  const c = await one('customers', { id: customerId });
  const r = await update('customers', customerId, { is_customer: true, converted_at: c?.converted_at ?? new Date(), status: 'won', updated_at: new Date() });
  await activity(customerId, 'converted', 'Converted from lead to customer', userId);
  return { converted_at: r?.converted_at };
}
crm.post('/customers/:id/convert', need('customers.edit'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  if (!(await one('agreements', { customer_id: c.id, status: 'accepted' }))) throw bad('Convert after an agreement is signed and approved.', 'Agreement স্বাক্ষর ও অনুমোদনের পর convert করুন।');
  await convert(c.id, req.user.id);
  await audit(req, 'customer.convert', 'customer', c.id);
  return { ok: true };
})));

crm.post('/customers/:id/assign', need('customers.assign'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  const u = await activeUser(req.body.user_id);
  const reason = optText(req.body.reason, 500);
  if (req.body.as === 'team') await addToTeam(c.id, u.id);
  else if (u.id !== c.assigned_to) {
    await update('customers', c.id, { assigned_to: u.id, updated_at: new Date(), updated_by: req.user.id });
    await insert('customer_assignments', { customer_id: c.id, from_user: c.assigned_to ?? null, to_user: u.id, changed_by: req.user.id, reason });
    // Open follow-ups move with the customer; done ones stay as history.
    if (c.assigned_to) await (await col('followups')).updateMany({ customer_id: c.id, assigned_to: c.assigned_to, done_at: null }, { $set: { assigned_to: u.id } });
    if (c.assigned_to) await notify([c.assigned_to], 'lead_reassigned', [`${c.restaurant_name} was reassigned to ${u.name}`, `${c.restaurant_name}-এর দায়িত্ব ${u.name}-কে দেওয়া হয়েছে`], '/');
  }
  await activity(c.id, 'assigned', `${req.body.as === 'team' ? 'Added to team' : 'Assigned to'}: ${u.name}${reason ? ` (${reason})` : ''}`, req.user.id);
  await audit(req, 'customer.assign', 'customer', c.id, { user: u.id, as: req.body.as ?? 'owner', from: c.assigned_to ?? null, reason });
  await notify([u.id], 'lead_assigned', [`You were assigned to ${c.restaurant_name}`, `${c.restaurant_name}-এর দায়িত্ব পেলেন`], `/customers/${c.id}`);
  return { ok: true };
})));

crm.get('/customers/:id/assignments', h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  let rows = await find('customer_assignments', { customer_id: c.id }, { sort: { id: -1 } });
  rows = await attach(rows, 'users', 'from_user', 'name', 'from_name');
  rows = await attach(rows, 'users', 'to_user', 'name', 'to_name');
  rows = await attach(rows, 'users', 'changed_by', 'name', 'changed_by_name');
  return rows.map(({ customer_id, ...r }) => r);
}));

crm.post('/customers/:id/notes', h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const channel = ['call', 'meeting', 'message', 'email', 'note'].includes(req.body.channel) ? req.body.channel : 'note';
  await activity(c.id, channel, text(req.body.text, 'Note', 'নোট', 500), req.user.id);
  return { ok: true };
}));

crm.post('/customers/:id/followups', need('customers.edit', 'visits.create'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id);
  const due = String(req.body.due_date ?? '');
  if (!isDate(due) || due < today()) throw bad('Choose today or a future date.', 'আজ বা পরের তারিখ দিন।');
  const assignee = req.body.assigned_to && can(req.user, 'customers.assign') ? (await activeUser(req.body.assigned_to)).id : c.assigned_to ?? req.user.id;
  await insert('followups', { customer_id: c.id, due_date: due, assigned_to: assignee, note: optText(req.body.note, 500), created_by: req.user.id });
  await update('customers', c.id, { followup_date: due });
  if (assignee !== req.user.id) await notify([assignee], 'followup_assigned', [`Follow-up for ${c.restaurant_name} on ${due}`, `${c.restaurant_name}-এর follow-up ${due} তারিখে`], `/customers/${c.id}`);
  await activity(c.id, 'followup_set', `Follow-up on ${due}`, req.user.id);
  await audit(req, 'followup.create', 'customer', c.id, { due });
  return { ok: true };
})));
crm.get('/followups', h(async (req) => {
  const scope = req.query.all === '1' && can(req.user, 'dashboard.management') ? {} : { assigned_to: req.user.id };
  let rows = await find('followups', { ...scope, done_at: null }, { sort: { due_date: 1 }, limit: 200 });
  const custs = new Map((await find('customers', { id: { $in: rows.map((r) => r.customer_id) } }, { projection: { id: 1, restaurant_name: 1, phone: 1 } })).map((c) => [c.id, c]));
  rows = rows.map((f) => ({ ...f, restaurant_name: custs.get(f.customer_id)?.restaurant_name, phone: custs.get(f.customer_id)?.phone }));
  return attach(rows, 'users', 'assigned_to', 'name', 'assigned_name');
}));
crm.post('/followups/:id/done', h(async (req) => tx(async () => {
  const f = await one('followups', { id: idOf(req.params.id) });
  if (!f) throw notFound();
  await customerFor(req.user, f.customer_id);
  const outcome = text(req.body.outcome, 'Outcome', 'ফলাফল', 500);
  // Only one person can complete it: the update applies only while it is still open.
  if (!(await updateWhere('followups', { id: f.id, done_at: null }, { done_at: new Date(), done_by: req.user.id, outcome }))) throw conflict('Already completed.', 'আগেই শেষ হয়েছে।');
  const next = await one('followups', { customer_id: f.customer_id, done_at: null }, { sort: { due_date: 1 } });
  await update('customers', f.customer_id, { followup_date: next?.due_date ?? null });
  await activity(f.customer_id, 'followup_done', `Follow-up done: ${outcome}`, req.user.id);
  await audit(req, 'followup.done', 'customer', f.customer_id);
  return { ok: true };
})));

/* ---------------- field visits ---------------- */
export function cleanVisit(d: any): VisitData {
  // Keep only known keys; values are fully validated on submit.
  const keep = (fields: { key: string }[], src: any) => Object.fromEntries(fields.filter((f) => src && src[f.key] !== undefined).map((f) => [f.key, typeof src[f.key] === 'number' ? src[f.key] : String(src[f.key] ?? '').slice(0, 5000)]));
  const out: any = {};
  for (const s of VISIT_SECTIONS) out[s.key] = keep(s.fields, d?.[s.key]);
  out.printers = (Array.isArray(d?.printers) ? d.printers.slice(0, 30) : []).map((p: any) => keep(PRINTER_FIELDS, p));
  out.custom = (Array.isArray(d?.custom) ? d.custom.slice(0, 100) : []).map((p: any) => keep(CUSTOM_REQ_FIELDS, p));
  out.modules = Object.fromEntries(MODULES.filter(([k]) => d?.modules?.[k]).map(([k]) => [k, keep(MODULE_FIELDS, d.modules[k])]));
  out.portal = Object.fromEntries(Object.entries(PORTAL_PARTS).map(([k, fields]) => [k, keep(fields, d?.portal?.[k])]));
  return out;
}
export async function visitFor(user: User, id: unknown, _lock = false) {
  const v = await one('visits', { id: idOf(id) });
  if (!v) throw notFound();
  const customer = await customerFor(user, v.customer_id);
  return { v, customer };
}

crm.post('/customers/:id/visits', need('visits.create'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  const draft = await one('visits', { customer_id: c.id, employee_id: req.user.id, status: 'draft' });
  if (draft) return { id: draft.id, resumed: true };
  // Start from the last submitted answers so a follow-up visit does not repeat everything.
  const last = await one('visits', { customer_id: c.id, status: 'submitted', cycle: c.cycle }, { sort: { submitted_at: -1 } });
  const data: any = last ? { ...last.data, info: {} } : { profile: { outlets: c.outlets ?? '', daily_orders: c.daily_orders ?? '' } };
  const v = await insert('visits', { customer_id: c.id, cycle: c.cycle, employee_id: req.user.id, data: json(data), updated_by: req.user.id });
  await audit(req, 'visit.start', 'visit', v.id);
  return { id: v.id, resumed: false };
})));

crm.get('/visits/:id', h(async (req) => {
  const { v, customer } = await visitFor(req.user, req.params.id);
  return { ...v, customer: { id: customer.id, restaurant_name: customer.restaurant_name, business_name: customer.business_name }, employee_name: await userName(v.employee_id) };
}));

crm.put('/visits/:id', need('visits.create'), h(async (req) => tx(async () => {
  const { v } = await visitFor(req.user, req.params.id, true);
  if (v.employee_id !== req.user.id) throw forbidden();
  if (v.status !== 'draft') throw conflict('A submitted visit cannot be edited. Start a new visit.', 'জমা দেওয়া visit বদলানো যায় না। নতুন visit শুরু করুন।');
  const data: any = req.body.data ?? {};
  await updateWhere('visits', { id: v.id, status: 'draft' }, { data: json(cleanVisit({ ...data, portal: data.portal ?? v.data?.portal })), updated_at: new Date(), updated_by: req.user.id }, { $inc: { version: 1 } });
  return { ok: true, saved_at: new Date() };
})));

crm.post('/visits/:id/submit', need('visits.create'), h(async (req) => tx(async () => {
  const { v, customer: c } = await visitFor(req.user, req.params.id, true);
  if (v.employee_id !== req.user.id) throw forbidden();
  if (v.status !== 'draft') throw conflict('This visit was already submitted.', 'এই visit আগেই জমা হয়েছে।');
  if (v.cycle !== c.cycle) throw conflict('This draft belongs to an earlier opportunity. Start a new visit.', 'এই খসড়া আগের সুযোগের। নতুন visit শুরু করুন।');
  const data = cleanVisit(req.body.data ?? v.data);
  const missing = visitProblems(data);
  if (missing.length) throw bad('Complete the required fields before submitting.', 'জমা দেওয়ার আগে দরকারি তথ্য পূরণ করুন।', { missing });
  const { reference } = await finalizeVisit(req, v, c, data);
  return { ok: true, customer_id: c.id, reference };
})));

/**
 * Saves a validated visit as submitted and applies it: printers, requirements, customer status, follow-up,
 * history and notifications. Used by the admin visit form and the Salesman Portal.
 * The first write is conditional on the visit still being the same draft version, so a double submit cannot run twice.
 */
export async function finalizeVisit(req: Request, v: any, c: any, data: VisitData) {
  const reference: string = v.reference ?? await nextNumber('VIS');
  const steps = { ...(v.steps ?? {}), submit: { status: 'completed', updated_at: new Date().toISOString(), completed_at: new Date().toISOString() } };
  const done = await updateWhere('visits', { id: v.id, status: 'draft', version: v.version }, { data: json(data), status: 'submitted', submitted_at: new Date(), updated_at: new Date(), updated_by: req.user.id,
    reference, review_status: 'pending', review_note: null, reviewed_by: null, reviewed_at: null, steps: json(steps), version: v.version + 1 });
  if (!done) throw conflict('This visit was changed or submitted at the same time. Reload and try again.', 'এই visit একই সময়ে বদলানো বা জমা হয়েছে। Reload করে আবার চেষ্টা করুন।', { reason: 'stale' });

  // Printers: the latest visit describes what is on site. Keep test results for unchanged hardware.
  const old = await find('printers', { customer_id: c.id, active: true });
  await (await col('printers')).updateMany({ customer_id: c.id }, { $set: { active: false } });
  for (const p of data.printers ?? []) {
    const clean: any = validate(PRINTER_FIELDS, p).data;
    const same = old.find((o) => ['purpose', 'model', 'connection', 'paper'].every((k) => String(o[k]).toLowerCase() === String(clean[k]).toLowerCase()));
    await insert('printers', { ...clean, customer_id: c.id, cycle: c.cycle, visit_id: v.id, compatibility: same?.compatibility, test_note: same?.test_note, tested_by: same?.tested_by, tested_at: same?.tested_at });
  }

  // Requirements: update in place so codes, feasibility decisions and links survive.
  const existing = await find('requirements', { customer_id: c.id, cycle: c.cycle });
  let n = await count('requirements', { customer_id: c.id });
  const save = async (match: any, row: Record<string, unknown>) => {
    if (match) await update('requirements', match.id, { ...row, active: true, visit_id: v.id, updated_at: new Date(), updated_by: req.user.id });
    else await insert('requirements', { ...row, customer_id: c.id, cycle: c.cycle, visit_id: v.id, code: `REQ-${c.id}-${String(++n).padStart(2, '0')}`, created_by: req.user.id, updated_by: req.user.id });
  };
  for (const [key, m] of Object.entries(data.modules ?? {})) {
    const match = existing.find((r) => r.kind === 'module' && r.module_key === key);
    const x: any = m;
    if (x.need === 'not_required') { if (match) await update('requirements', match.id, { need: 'not_required', active: false }); continue; }
    if (!x.need) continue;
    await save(match, { kind: 'module', module_key: key, title: labelOf(MODULES, key)[0], need: x.need, priority: x.priority, description: x.explanation || null, business_reason: x.problem || null, behavior: x.behavior || null, acceptance: x.acceptance || null });
  }
  const titles = new Set<string>();
  for (const r of data.custom ?? []) {
    const x: any = validate(CUSTOM_REQ_FIELDS, r).data;
    titles.add(x.title.toLowerCase());
    await save(existing.find((e) => e.kind === 'custom' && e.title.toLowerCase() === x.title.toLowerCase()),
      { kind: 'custom', title: x.title, description: x.description, business_reason: x.business_reason ?? null, priority: x.priority, module_key: x.module_key ?? null, feature_type: x.feature_type, required_by: x.required_by ?? null, acceptance: x.acceptance ?? null, need: 'required' });
  }
  for (const e of existing) if (e.kind === 'custom' && !titles.has(e.title.toLowerCase())) await update('requirements', e.id, { active: false });

  const a: any = data.android ?? {};
  const wants = a.wants_android_print === 'yes' || a.wants_android_print === 'not_sure';
  const info: any = data.info;
  const nextStatus = info.result === 'not_interested' ? 'lost' : info.result === 'meeting' ? 'meeting_scheduled' : info.result === 'requirements' ? 'requirement_collection' : 'site_visit_completed';
  const early = ['new', 'contacted', 'interested', 'meeting_scheduled', 'site_visit_completed', 'requirement_collection', 'lost', 'on_hold'].includes(c.status);
  await update('customers', c.id, {
    android_requested: wants,
    android_status: !wants ? 'not_assessed' : ['compatible', 'not_compatible', 'alternative_required'].includes(c.android_status) && c.android_requested ? c.android_status : a.android_model && a.android_version ? 'pending_test' : 'pending_device_info',
    status: early ? nextStatus : c.status, status_reason: info.result === 'not_interested' ? info.notes.slice(0, 500) : c.status_reason ?? null,
    outlets: (data.profile as any).outlets ? Math.round(Number((data.profile as any).outlets)) : c.outlets,
    followup_date: info.next_followup || c.followup_date || null, updated_at: new Date(), updated_by: req.user.id,
  });
  // A corrected and resubmitted visit must not create the same follow-up twice.
  if (info.next_followup && !(await one('followups', { customer_id: c.id, due_date: info.next_followup, done_at: null })))
    await insert('followups', { customer_id: c.id, due_date: info.next_followup, assigned_to: c.assigned_to ?? req.user.id, note: 'From field visit', created_by: req.user.id });
  await activity(c.id, 'visit', `Field visit submitted (${reference}): ${info.purpose}`, req.user.id);
  await audit(req, 'visit.submit', 'visit', v.id, { reference });
  await notify([...(await usersWithRole('super_admin', 'pm')), ...(await usersWithRole('tech_lead'))], 'requirement_submitted', [`Field visit submitted: ${c.restaurant_name}`, `Field visit জমা হয়েছে: ${c.restaurant_name}`], `/customers/${c.id}`);
  return { reference, followup: info.next_followup || null };
}

/* ---------------- technical assessment ---------------- */
crm.patch('/requirements/:id', need('requirements.assess'), h(async (req) => tx(async () => {
  const r = await one('requirements', { id: idOf(req.params.id) });
  if (!r) throw notFound();
  await customerFor(req.user, r.customer_id);
  const b = req.body;
  const patch = {
    feasibility: b.feasibility === undefined ? undefined : pick(b.feasibility, FEASIBILITY, 'feasibility'),
    complexity: b.complexity ? pick(b.complexity, COMPLEXITY, 'complexity') : undefined,
    extra_cost: b.extra_cost === undefined ? undefined : pick(b.extra_cost, EXTRA_COST, 'cost option'),
    approval_status: b.approval_status === undefined ? undefined : pick(b.approval_status, REQ_APPROVAL, 'approval status'),
    responsible_team: b.responsible_team === undefined ? undefined : optText(b.responsible_team, 100),
    assess_note: b.assess_note === undefined ? undefined : optText(b.assess_note, 2000),
  };
  await update('requirements', r.id, { ...patch, updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'requirement.assess', 'requirement', r.id, patch);
  return { ok: true };
})));

crm.post('/customers/:id/android', need('requirements.assess'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  const status = pick(req.body.status, ANDROID_STATUS, 'status');
  const note = optText(req.body.note, 2000);
  if (['compatible', 'not_compatible', 'alternative_required'].includes(status) && (!note || note.length < 15))
    throw bad('Write what was tested: phone, Android version, printer model, connection and result.', 'কী test হয়েছে লিখুন: phone, Android version, printer model, সংযোগ ও ফলাফল।');
  await update('customers', c.id, { android_status: status, android_note: note, updated_at: new Date(), updated_by: req.user.id });
  await activity(c.id, 'android', `Android printing status: ${labelOf(ANDROID_STATUS, status)[0]}`, req.user.id);
  await audit(req, 'android.validation', 'customer', c.id, { from: c.android_status, to: status, note });
  return { ok: true };
})));

crm.post('/printers/:id/compatibility', need('requirements.assess'), h(async (req) => tx(async () => {
  const p = await one('printers', { id: idOf(req.params.id), active: true });
  if (!p) throw notFound();
  await customerFor(req.user, p.customer_id);
  const compatibility = pick(req.body.compatibility, PRINTER_COMPAT, 'result');
  const note = optText(req.body.test_note, 2000);
  if (compatibility !== 'pending_validation' && (!note || note.length < 15)) throw bad('Describe the physical test that was run.', 'হাতে-কলমে কী test করা হয়েছে লিখুন।');
  await update('printers', p.id, { compatibility, test_note: note, tested_by: req.user.id, tested_at: new Date() });
  await audit(req, 'printer.compatibility', 'printer', p.id, { from: p.compatibility, to: compatibility, note });
  return { ok: true };
})));
