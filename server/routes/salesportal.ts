/**
 * Salesman Portal API and the admin "Sales Team Management" API.
 * Same database, same session cookie and same access rules as the admin panel.
 *  - A salesperson's lists are limited to customers whose owner (customers.assigned_to) is them.
 *  - Single records go through customerFor(), which answers "not found" for anything the user may not see.
 *  - Visit answers are written only by the employee who owns the visit, step by step, with a version check
 *    that is applied atomically (the update only happens if the stored version is still the one the phone had).
 */
import { Router } from 'express';
import { addDays, attach, col, count, countBy, find, istDay, one, tx, update, updateWhere, userName } from '../db';
import { activity, audit, bad, conflict, customerFor, escapeRegex, forbidden, h, idOf, need, notFound, notify, optText, pick, today, type User } from '../lib';
import { CUSTOMER_FIELDS, validate, visitProblems } from '../../shared/core';
import { DATA_STEPS, INTRO_CUSTOMER_KEYS, STEP_KEYS, STEP_PARTS, progress, stepProblems, type PortalData, type StepKey, type Steps } from '../../shared/salesportal';
import { cleanVisit, finalizeVisit, visitFor } from './crm';

export const salesPortal = Router();
const phoneNorm = (p: unknown) => String(p ?? '').replace(/\D/g, '').slice(-10);
const withProgress = <T extends { steps?: Steps }>(v: T) => ({ ...v, progress: progress(v.steps) });
const named = (rows: any[]) => attach(rows, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name');

/* ---------------- preferences ---------------- */
salesPortal.put('/me/language', h(async (req) => {
  const language = pick<'en' | 'bn'>(req.body?.language, [['en', ['English', 'English']], ['bn', ['বাংলা', 'বাংলা']]], 'language');
  await (await col('users')).updateOne({ id: req.user.id }, { $set: { language, updated_at: new Date() } });
  return { ok: true, language };
}));

/* ---------------- salesperson dashboard ---------------- */
salesPortal.get('/sp/dashboard', need('visits.create'), h(async (req) => {
  const me = req.user.id;
  const d = today();
  const mine = (await find('customers', { assigned_to: me }, { projection: { id: 1 } })).map((c) => c.id);
  const submitted = await find('visits', { employee_id: me, status: 'submitted' }, { projection: { id: 1 } });
  const withReqs = new Set(await (await col('requirements')).distinct('visit_id', { visit_id: { $in: submitted.map((v) => v.id) } }));
  const counts = {
    assigned: mine.length,
    leads: await count('customers', { assigned_to: me, is_customer: false, status: { $ne: 'lost' } }),
    new_leads: await count('customers', { assigned_to: me, is_customer: false, status: 'new' }),
    active_customers: await count('customers', { assigned_to: me, is_customer: true }),
    visits_completed: submitted.length,
    pending_visits: await count('visits', { employee_id: me, status: 'draft', customer_id: { $in: mine } }),
    followups_due: await count('followups', { assigned_to: me, done_at: null, due_date: { $lte: d }, customer_id: { $in: mine } }),
    completed_forms: submitted.filter((v) => withReqs.has(v.id)).length,
  };
  // Drafts on customers the salesperson still owns. A reassigned customer's draft stays with management.
  const drafts = (await named(await find('visits', { employee_id: me, status: 'draft', customer_id: { $in: mine } }, { sort: { updated_at: -1 }, limit: 50, projection: { data: 0 } })))
    .map((v) => withProgress({ ...v, updated_day: istDay(v.updated_at), created_day: istDay(v.created_at) }));
  const cityOf = new Map((await find('customers', { id: { $in: mine } }, { projection: { id: 1, city: 1, phone: 1 } })).map((c) => [c.id, c]));
  for (const v of drafts as any[]) v.city = cityOf.get(v.customer_id)?.city;
  const followups = (await named(await find('followups', { assigned_to: me, done_at: null, customer_id: { $in: mine }, due_date: { $lte: addDays(d, 14) } }, { sort: { due_date: 1 }, limit: 100 })))
    .map((f) => ({ ...f, phone: cityOf.get(f.customer_id)?.phone, city: cityOf.get(f.customer_id)?.city }));
  const completed = (await named(await find('visits', { employee_id: me, status: 'submitted' }, { sort: { submitted_at: -1 }, limit: 30, projection: { data: 0 } }))).map(withProgress);
  const doneFollowups = await named(await find('followups', { done_by: me, done_at: { $ne: null } }, { sort: { done_at: -1 }, limit: 30 }));
  const ready = drafts.filter((v) => DATA_STEPS.every((k) => v.steps?.[k]?.status === 'completed'));
  const corrections = drafts.filter((v) => v.review_status === 'correction_requested');
  return {
    today: d,
    counts: { ...counts, pending_submissions: new Set([...ready, ...corrections].map((v) => v.id)).size },
    today_followups: followups.filter((f) => f.due_date === d),
    overdue_followups: followups.filter((f) => f.due_date < d),
    upcoming_followups: followups.filter((f) => f.due_date > d),
    today_visits: drafts.filter((v: any) => v.updated_day === d || v.created_day === d),
    drafts, corrections, completed, done_followups: doneFollowups,
  };
}));

/* ---------------- my customers and leads ---------------- */
salesPortal.get('/sp/customers', need('visits.create'), h(async (req) => {
  const me = req.user.id;
  const filter: any = { assigned_to: me };
  if (req.query.kind === 'customer') filter.is_customer = true;
  if (req.query.kind === 'lead') filter.is_customer = false;
  const s = String(req.query.search ?? '').trim().slice(0, 100);
  if (s) { const rx = new RegExp(escapeRegex(s), 'i'); filter.$or = ['restaurant_name', 'owner_name', 'phone', 'city'].map((k) => ({ [k]: rx })); }
  const rows = await find('customers', filter, { sort: { updated_at: -1 }, limit: 200, projection: { id: 1, restaurant_name: 1, owner_name: 1, phone: 1, city: 1, status: 1, is_customer: 1, followup_date: 1, updated_at: 1 } });
  const ids = rows.map((r) => r.id);
  const drafts = await find('visits', { customer_id: { $in: ids }, employee_id: me, status: 'draft' }, { sort: { id: -1 }, projection: { id: 1, customer_id: 1, steps: 1, review_status: 1 } });
  const lastVisit = new Map<number, Date>();
  for (const v of await find('visits', { customer_id: { $in: ids }, status: 'submitted' }, { projection: { customer_id: 1, submitted_at: 1 } }))
    if (!lastVisit.get(v.customer_id) || v.submitted_at > lastVisit.get(v.customer_id)!) lastVisit.set(v.customer_id, v.submitted_at);
  return rows.map((r) => {
    const dr = drafts.find((x) => x.customer_id === r.id);
    return { ...r, draft: dr ? withProgress({ id: dr.id, steps: dr.steps, review_status: dr.review_status }) : null, last_visit: lastVisit.get(r.id) ?? null };
  });
}));

salesPortal.get('/sp/customers/:id', need('visits.create'), h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  return {
    customer: c,
    visits: (await attach(await find('visits', { customer_id: c.id }, { sort: { id: -1 }, projection: { id: 1, status: 1, reference: 1, review_status: 1, review_note: 1, steps: 1, created_at: 1, submitted_at: 1, employee_id: 1 } }), 'users', 'employee_id', 'name', 'employee_name')).map(withProgress),
    followups: (await attach(await find('followups', { customer_id: c.id }), 'users', 'assigned_to', 'name', 'assigned_name'))
      .sort((a, b) => (a.done_at ? 1 : 0) - (b.done_at ? 1 : 0) || String(a.due_date).localeCompare(String(b.due_date))),
    requirements: await find('requirements', { customer_id: c.id, active: true }, { sort: { id: 1 }, projection: { id: 1, code: 1, title: 1, need: 1, priority: 1, feasibility: 1 } }),
    activities: await attach(await find('activities', { customer_id: c.id }, { sort: { id: -1 }, limit: 50 }), 'users', 'user_id', 'name', 'user_name'),
  };
}));

/* ---------------- guided visit ---------------- */
async function visitPayload(user: User, id: unknown) {
  const { v, customer: c } = await visitFor(user, id);
  const data = v.data as PortalData;
  const problems = Object.fromEntries(STEP_KEYS.map((k) => [k, stepProblems(k, data, c)]));
  return {
    id: v.id, status: v.status, version: v.version, reference: v.reference, review_status: v.review_status, review_note: v.review_note, reviewed_at: v.reviewed_at,
    employee_id: v.employee_id, employee_name: await userName(v.employee_id),
    created_at: v.created_at, updated_at: v.updated_at, submitted_at: v.submitted_at,
    steps: (v.steps ?? {}) as Steps, progress: progress(v.steps), problems, data,
    customer: Object.fromEntries(['id', 'business_name', 'status', 'is_customer', 'assigned_to', ...INTRO_CUSTOMER_KEYS].map((k) => [k, c[k] ?? null])),
    photos: await find('attachments', { entity_type: 'visit', entity_id: v.id }, { sort: { id: 1 }, projection: { id: 1, filename: 1, mime: 1, label: 1, uploaded_at: 1 } }),
  };
}
salesPortal.get('/sp/visits/:id', h(async (req) => visitPayload(req.user, req.params.id)));

/** Checks the caller may change the visit, and that they are working on the latest version. */
async function ownDraft(user: User, id: unknown, version: unknown) {
  const { v, customer: c } = await visitFor(user, id, true);
  if (v.employee_id !== user.id) throw forbidden();
  if (c.assigned_to !== user.id) throw forbidden(); // customer was reassigned: the draft is now read-only for this person
  if (v.status !== 'draft') throw conflict('This visit was already submitted.', 'এই visit আগেই জমা হয়েছে।');
  if (Number(version) !== v.version) throw stale(v.version);
  return { v, c };
}
/**
 * The business category decides which discovery questions apply (shared/playbook.ts). It is taken from the customer
 * record — never from the phone — so the visit and the customer can't disagree. No category = restaurant, as before.
 */
function withCategory(data: PortalData, c: any): PortalData {
  const profile: any = { ...(data.profile ?? {}) };
  if (c.business_category) profile.business_kind = c.business_category; else delete profile.business_kind;
  data.profile = profile;
  return data;
}
const stale = (version: number) => conflict('This visit was changed on another device or browser. Reload to see the latest answers — your unsaved changes are kept on screen.', 'এই visit অন্য device বা browser-এ বদলানো হয়েছে। সর্বশেষ উত্তর দেখতে reload করুন — আপনার save না হওয়া বদল screen-এ থেকে যাবে।', { reason: 'stale', version });

salesPortal.put('/sp/visits/:id/steps/:key', need('visits.create'), h(async (req) => tx(async () => {
  const key = String(req.params.key) as StepKey;
  if (!STEP_KEYS.includes(key) || key === 'submit') throw notFound();
  const { v, c: before } = await ownDraft(req.user, req.params.id, req.body?.version);
  const parts = STEP_PARTS[key as Exclude<StepKey, 'submit'>];
  const incoming: any = req.body?.data ?? {};
  const merged: any = structuredClone(v.data ?? {});
  // Only the parts that belong to this step are written; other steps cannot be overwritten from here.
  if (parts.info) merged.info = { ...(merged.info ?? {}), ...Object.fromEntries(parts.info.filter((k) => incoming.info && k in incoming.info).map((k) => [k, incoming.info[k]])) };
  for (const s of parts.sections ?? []) if (incoming[s] !== undefined) merged[s] = incoming[s];
  for (const l of parts.lists ?? []) if (incoming[l] !== undefined) merged[l] = incoming[l];
  for (const p of parts.portal ?? []) if (incoming.portal?.[p] !== undefined) merged.portal = { ...(merged.portal ?? {}), [p]: incoming.portal[p] };
  const data = cleanVisit(merged) as PortalData;

  // Step 1 also updates the customer record itself (validated before anything is written).
  let c = before;
  let customerPatch: Record<string, unknown> | null = null;
  let changed: string[] = [];
  if (key === 'intro' && req.body?.customer && typeof req.body.customer === 'object') {
    const input = Object.fromEntries(INTRO_CUSTOMER_KEYS.filter((k) => k in req.body.customer).map((k) => [k, req.body.customer[k]]));
    const fields = CUSTOMER_FIELDS.filter((f) => INTRO_CUSTOMER_KEYS.includes(f.key));
    const { data: clean, errors } = validate(fields, input, { partial: true });
    for (const f of fields) if (f.required && f.key in clean && clean[f.key] == null) errors[f.key] = 'required';
    if (Object.keys(errors).length) throw bad('Some customer details are missing or not valid.', 'গ্রাহকের কিছু তথ্য বাকি বা সঠিক নয়।', { customer: errors });
    customerPatch = { ...clean };
    if (customerPatch.outlets != null) customerPatch.outlets = Math.round(Number(customerPatch.outlets));
    if (customerPatch.phone) customerPatch.phone_norm = phoneNorm(customerPatch.phone);
    changed = Object.keys(customerPatch).filter((k) => k !== 'phone_norm' && String(customerPatch![k] ?? '') !== String(before[k] ?? ''));
    if (changed.length) c = { ...before, ...customerPatch };
  }

  withCategory(data, c);
  const problems = stepProblems(key, data, c);
  const prev = (v.steps ?? {})[key]?.status;
  const now = new Date().toISOString();
  const status = req.body?.complete === true
    ? (problems.length ? 'needs_attention' : 'completed')
    : prev === 'completed' ? (problems.length ? 'needs_attention' : 'completed')
    : prev === 'needs_attention' && !problems.length ? 'in_progress' : prev === 'needs_attention' ? 'needs_attention' : 'in_progress';
  const steps: Steps = { ...(v.steps ?? {}), [key]: { status, updated_at: now, completed_at: status === 'completed' ? ((v.steps ?? {})[key]?.completed_at ?? now) : null, note: (v.steps ?? {})[key]?.note ?? null } };
  const version = v.version + 1;
  // Compare-and-set: only succeeds if nobody saved this visit since it was read.
  if (!(await updateWhere('visits', { id: v.id, status: 'draft', version: v.version }, { data, steps, version, updated_at: new Date(), updated_by: req.user.id }))) throw stale(v.version + 1);
  if (changed.length) {
    await update('customers', before.id, { ...customerPatch, updated_at: new Date(), updated_by: req.user.id });
    await activity(before.id, 'updated', `Details updated in Salesman Portal: ${changed.join(', ')}`, req.user.id);
    await audit(req, 'customer.update', 'customer', before.id, Object.fromEntries(changed.map((k) => [k, { from: before[k] ?? null, to: customerPatch![k] }])));
  }
  if (status !== prev) await audit(req, 'visit.step', 'visit', v.id, { customer: c.id, step: key, from: prev ?? 'not_started', to: status });
  return { ok: true, version, status, steps, progress: progress(steps), problems, saved_at: now };
})));

salesPortal.post('/sp/visits/:id/submit', need('visits.create'), h(async (req) => tx(async () => {
  const { v, c } = await ownDraft(req.user, req.params.id, req.body?.version);
  if (v.cycle !== c.cycle) throw conflict('This draft belongs to an earlier opportunity. Start a new visit.', 'এই খসড়া আগের সুযোগের। নতুন visit শুরু করুন।');
  const data = withCategory(cleanVisit(v.data) as PortalData, c);
  // Re-check every step from the saved data; a stored "completed" flag alone is not trusted.
  const incomplete = DATA_STEPS.map((k) => ({ step: k, status: v.steps?.[k]?.status ?? 'not_started', problems: stepProblems(k, data, c) }))
    .filter((s) => s.status !== 'completed' || s.problems.length);
  if (incomplete.length) throw bad('Some steps are not complete yet.', 'কিছু ধাপ এখনো সম্পূর্ণ হয়নি।', { incomplete });
  // The same whole-visit rules the admin visit form uses (e.g. “requirements collected” needs at least one requirement).
  const missing = visitProblems(data);
  if (missing.length) throw bad('Complete the required fields before submitting.', 'জমা দেওয়ার আগে দরকারি তথ্য পূরণ করুন।', { missing });
  const { reference, followup } = await finalizeVisit(req, v, c, data);
  return { ok: true, reference, customer_id: c.id, followup };
})));

/* ---------------- admin: Sales Team Management ---------------- */
const TEAM_ROLES = ['sales', 'presales'];
salesPortal.get('/sales-team', need('sales.review', 'employees.view'), h(async () => {
  const d = today();
  const monthStart = new Date(`${d.slice(0, 8)}01T00:00:00+05:30`);
  const users = await find('users', { role: { $in: TEAM_ROLES } }, { sort: { active: -1, name: 1 }, projection: { id: 1, name: 1, email: 1, role: 1, phone: 1, active: 1, language: 1 } });
  // One grouped count per measure for the whole team (in parallel) instead of ~13 sequential counts per person.
  const ids = { $in: users.map((u) => u.id) };
  const [customers, newLeads, active, drafts, submitted, awaiting, approved, due, overdue, doneMonth, visitsMonth, last] = await Promise.all([
    countBy('customers', 'assigned_to', { assigned_to: ids }),
    countBy('customers', 'assigned_to', { assigned_to: ids, is_customer: false, status: 'new' }),
    countBy('customers', 'assigned_to', { assigned_to: ids, is_customer: true }),
    countBy('visits', 'employee_id', { employee_id: ids, status: 'draft' }),
    countBy('visits', 'employee_id', { employee_id: ids, status: 'submitted' }),
    countBy('visits', 'employee_id', { employee_id: ids, status: 'submitted', review_status: 'pending' }),
    countBy('visits', 'employee_id', { employee_id: ids, review_status: 'approved' }),
    countBy('followups', 'assigned_to', { assigned_to: ids, done_at: null, due_date: { $lte: d } }),
    countBy('followups', 'assigned_to', { assigned_to: ids, done_at: null, due_date: { $lt: d } }),
    countBy('followups', 'done_by', { done_by: ids, done_at: { $gte: monthStart } }),
    countBy('visits', 'employee_id', { employee_id: ids, status: 'submitted', submitted_at: { $gte: monthStart } }),
    Promise.all(users.map((u) => one('audit_logs', { user_id: u.id }, { sort: { id: -1 }, projection: { created_at: 1 } }))),
  ]);
  const n = (m: Map<unknown, number>, id: number) => m.get(id) ?? 0;
  const people = users.map((u, i) => ({ ...u,
    customers: n(customers, u.id), new_leads: n(newLeads, u.id), active_customers: n(active, u.id), drafts: n(drafts, u.id), submitted: n(submitted, u.id),
    awaiting_review: n(awaiting, u.id), approved: n(approved, u.id), followups_due: n(due, u.id), followups_overdue: n(overdue, u.id),
    followups_done_month: n(doneMonth, u.id), visits_month: n(visitsMonth, u.id), last_activity: last[i]?.created_at ?? null }));
  const [tDrafts, tAwaiting, tCorrections, tNew, tUnassigned] = await Promise.all([count('visits', { status: 'draft' }), count('visits', { status: 'submitted', review_status: 'pending' }),
    count('visits', { review_status: 'correction_requested' }), count('customers', { is_customer: false, status: 'new' }), count('customers', { assigned_to: null })]);
  const totals = { drafts: tDrafts, awaiting_review: tAwaiting, corrections: tCorrections, new_leads: tNew, unassigned: tUnassigned };
  return { people, totals, server_time: new Date().toISOString() };
}));

salesPortal.get('/sales-team/visits', need('sales.review', 'employees.view'), h(async (req) => {
  const filter: any = {};
  const st = String(req.query.status ?? 'active');
  if (st === 'active') filter.$or = [{ status: 'draft' }, { review_status: 'pending' }];
  else if (st === 'draft') filter.status = 'draft';
  else if (['pending', 'approved', 'rejected', 'correction_requested'].includes(st)) filter.review_status = st;
  if (req.query.user) filter.employee_id = idOf(req.query.user);
  let rows = await find('visits', filter, { sort: { updated_at: -1 }, limit: 200, projection: { data: 0 } });
  const custs = new Map((await find('customers', { id: { $in: rows.map((r) => r.customer_id) } }, { projection: { id: 1, restaurant_name: 1, city: 1, assigned_to: 1 } })).map((c) => [c.id, c]));
  rows = rows.map((r) => ({ ...r, restaurant_name: custs.get(r.customer_id)?.restaurant_name, city: custs.get(r.customer_id)?.city, assigned_to: custs.get(r.customer_id)?.assigned_to ?? null }));
  rows = await attach(rows, 'users', 'employee_id', 'name', 'employee_name');
  rows = await attach(rows, 'users', 'assigned_to', 'name', 'owner_name');
  return { rows: rows.map(withProgress), server_time: new Date().toISOString() };
}));

salesPortal.post('/sales-team/visits/:id/review', need('sales.review'), h(async (req) => tx(async () => {
  const v = await one('visits', { id: idOf(req.params.id) });
  if (!v) throw notFound();
  const c = await customerFor(req.user, v.customer_id);
  const action = pick<'approve' | 'reject' | 'request_correction'>(req.body?.action, [['approve', ['Approve', '']], ['reject', ['Reject', '']], ['request_correction', ['Request correction', '']]], 'action');
  const note = optText(req.body?.note, 2000);
  if (v.employee_id === req.user.id) throw bad('You cannot review your own visit.', 'নিজের visit নিজে review করা যায় না।');
  if (v.status !== 'submitted' || v.review_status !== 'pending') throw conflict('Only a submitted visit that is waiting for review can be reviewed.', 'শুধু জমা দেওয়া ও review-র অপেক্ষায় থাকা visit review করা যায়।');
  if (action !== 'approve' && (!note || note.length < 5)) throw bad('Write what is wrong or what must be corrected.', 'কী ভুল বা কী ঠিক করতে হবে লিখুন।');
  const now = new Date().toISOString();
  const pending = { id: v.id, status: 'submitted', review_status: 'pending', version: v.version };
  if (action === 'request_correction') {
    const flagged: string[] = Array.isArray(req.body?.steps) ? req.body.steps.filter((k: string) => (DATA_STEPS as readonly string[]).includes(k)) : [];
    if (!flagged.length) throw bad('Choose at least one step to correct.', 'অন্তত একটি ধাপ বেছে নিন যা ঠিক করতে হবে।');
    const steps: Steps = { ...(v.steps ?? {}) };
    for (const k of flagged) steps[k as StepKey] = { ...(steps[k as StepKey] ?? {}), status: 'needs_attention', updated_at: now, completed_at: null, note };
    steps.submit = { status: 'not_started', updated_at: now, completed_at: null };
    // The visit goes back to its author as a draft. Requirements already created stay and are updated on resubmission.
    if (!(await updateWhere('visits', pending, { status: 'draft', review_status: 'correction_requested', review_note: note, reviewed_by: req.user.id, reviewed_at: new Date(), steps, version: v.version + 1, updated_at: new Date() })))
      throw conflict('Someone else reviewed this visit at the same time.', 'একই সময়ে অন্য কেউ এই visit review করেছেন।');
    await notify([v.employee_id], 'visit_correction', [`Correction requested: ${c.restaurant_name} (${v.reference})`, `সংশোধন চাওয়া হয়েছে: ${c.restaurant_name} (${v.reference})`], `/visits/${v.id}`);
  } else {
    const status = action === 'approve' ? 'approved' : 'rejected';
    if (!(await updateWhere('visits', pending, { review_status: status, review_note: note, reviewed_by: req.user.id, reviewed_at: new Date(), version: v.version + 1 })))
      throw conflict('Someone else reviewed this visit at the same time.', 'একই সময়ে অন্য কেউ এই visit review করেছেন।');
    await notify([v.employee_id], `visit_${status}`, [`Visit ${status}: ${c.restaurant_name} (${v.reference})`, `Visit ${status === 'approved' ? 'অনুমোদিত' : 'বাতিল'}: ${c.restaurant_name} (${v.reference})`], `/visits/${v.id}`);
  }
  await activity(c.id, 'visit_review', `Visit ${v.reference}: ${action.replace('_', ' ')}${note ? ` — ${note}` : ''}`, req.user.id);
  await audit(req, 'visit.review', 'visit', v.id, { customer: c.id, action, note, steps: req.body?.steps ?? null });
  return { ok: true };
})));
