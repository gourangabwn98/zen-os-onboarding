/**
 * Salesman Portal 2.0 — the self-guided assistant API.
 *
 * Everything here is computed from persisted records (nothing is invented) and goes through the same access rules as
 * the rest of the backend:
 *  - lists are limited to customers the salesperson currently owns (customers.assigned_to = me);
 *  - single customers go through customerFor(), which answers 404 for anything the user may not see;
 *  - money details (quotation amounts, invoices, payments) are shown only with the matching permission.
 * The "next best action" and the journey come from shared/lifecycle.ts (pure, unit-tested). The official 16-stage
 * process (server/workflow.ts) is returned alongside it, unchanged.
 */
import { Router } from 'express';
import { addDays, attach, col, count, find, insert, istStart, one, tx, update, updateWhere, userName } from '../db';
import { activity, audit, bad, can, conflict, customerFor, escapeRegex, forbidden, h, idOf, need, notFound, notify, optText, text, today, type User } from '../lib';
import { isDate, labelOf, LEAD_STATUS } from '../../shared/core';
import { TASK_CATEGORIES, compareActions, journey, nextAction, type NextAction, type Snapshot } from '../../shared/lifecycle';
import { progress } from '../../shared/salesportal';
import { workflowState } from '../workflow';
import { invoiceView } from './finance';
import { providers } from '../comms';

export const salesAssist = Router();
const portal = need('visits.create');

/* ---------------- snapshots: one query per collection for any number of customers ---------------- */
const CONTACT_TYPES = ['call', 'meeting', 'message', 'email'];
const CUSTOMER_PROJECTION = { id: 1, restaurant_name: 1, business_name: 1, owner_name: 1, contact_person: 1, phone: 1, email: 1, city: 1, status: 1, is_customer: 1, cycle: 1, assigned_to: 1, followup_date: 1, business_category: 1, interested_service: 1, lead_source: 1, created_at: 1, updated_at: 1 };
const best = <T extends { id: number }>(rows: T[], preferred: (r: T) => boolean) => [...rows].sort((a, b) => Number(preferred(b)) - Number(preferred(a)) || b.id - a.id)[0] ?? null;
const iso = (d: unknown) => (d ? new Date(d as any).toISOString() : null);

export interface Assessed { customer: any; snap: Snapshot; action: NextAction; journey: ReturnType<typeof journey> }

export async function assess(customers: any[], user: User): Promise<Assessed[]> {
  if (!customers.length) return [];
  const ids = customers.map((c) => c.id);
  const inIds = { customer_id: { $in: ids } };
  const [visits, followups, contactedIds, crds, quotes, agreements, projects, invoices, tickets, feedback] = await Promise.all([
    find('visits', inIds, { projection: { id: 1, customer_id: 1, cycle: 1, status: 1, employee_id: 1, steps: 1, review_status: 1, submitted_at: 1, reference: 1 } }),
    find('followups', { ...inIds, done_at: null }, { sort: { due_date: 1, id: 1 }, projection: { id: 1, customer_id: 1, due_date: 1, note: 1 } }),
    (await col('activities')).distinct('customer_id', { ...inIds, type: { $in: CONTACT_TYPES } }),
    find('crds', inIds, { projection: { id: 1, customer_id: 1, cycle: 1, status: 1, version: 1 } }),
    find('quotations', { ...inIds, superseded: { $ne: true } }, { projection: { id: 1, customer_id: 1, cycle: 1, number: 1, status: 1, sent_at: 1 } }),
    find('agreements', inIds, { projection: { id: 1, customer_id: 1, cycle: 1, status: 1 } }),
    find('projects', { ...inIds, stage: { $ne: 'cancelled' } }, { projection: { id: 1, customer_id: 1, cycle: 1, code: 1, stage: 1, held_from: 1 } }),
    find('invoices', { ...inIds, status: 'issued' }).then(invoiceView),
    find('tickets', { ...inIds, status: { $nin: ['resolved', 'closed'] } }, { projection: { customer_id: 1 } }),
    find('feedback', inIds, { projection: { customer_id: 1 } }),
  ]);
  const contacted = new Set(contactedIds);
  const d = today();
  // Group every list by customer once (linear), instead of scanning each whole list for every customer.
  const byCustomer = <T extends { customer_id: number }>(rows: T[]) => {
    const m = new Map<number, T[]>();
    for (const r of rows) { const list = m.get(r.customer_id); if (list) list.push(r); else m.set(r.customer_id, [r]); }
    return (id: number) => m.get(id) ?? [];
  };
  const [visitsOf, followupsOf, crdsOf, quotesOf, agreementsOf, projectsOf, invoicesOf, ticketsOf, feedbackOf] =
    [visits, followups, crds, quotes, agreements, projects, invoices, tickets, feedback].map((rows) => byCustomer(rows as any[]));
  return customers.map((c) => {
    const cyc = (r: any) => (r.cycle ?? 1) === (c.cycle ?? 1);
    const draft = visitsOf(c.id).filter((v) => cyc(v) && v.status === 'draft' && v.employee_id === user.id).sort((a, b) => b.id - a.id)[0];
    const submitted = visitsOf(c.id).filter((v) => cyc(v) && v.status === 'submitted').sort((a, b) => String(iso(b.submitted_at)).localeCompare(String(iso(a.submitted_at))) || b.id - a.id);
    const crd = best(crdsOf(c.id).filter(cyc), (r) => r.status === 'approved');
    const quote = best(quotesOf(c.id).filter(cyc), (r) => r.status === 'accepted');
    const agr = best(agreementsOf(c.id).filter(cyc), (r) => r.status === 'accepted');
    const project = projectsOf(c.id).filter(cyc).sort((a, b) => b.id - a.id)[0];
    const inv = invoicesOf(c.id);
    const snap: Snapshot = {
      today: d,
      customer: { id: c.id, name: c.restaurant_name ?? c.business_name ?? `#${c.id}`, status: c.status, is_customer: !!c.is_customer, cycle: c.cycle ?? 1, assigned_to: c.assigned_to ?? null },
      myDraft: draft ? { id: draft.id, percent: progress(draft.steps).percent, review_status: draft.review_status } : null,
      lastVisit: submitted[0] ? { id: submitted[0].id, review_status: submitted[0].review_status, submitted_at: iso(submitted[0].submitted_at), reference: submitted[0].reference } : null,
      visitsSubmitted: submitted.length,
      contacted: contacted.has(c.id),
      followups: followupsOf(c.id).map((f) => ({ id: f.id, due_date: f.due_date, note: f.note ?? null })),
      crd: crd ? { id: crd.id, status: crd.status, version: crd.version } : null,
      quote: quote ? { id: quote.id, number: quote.number, status: quote.status, sent_at: iso(quote.sent_at) } : null,
      agreement: agr ? { id: agr.id, status: agr.status } : null,
      project: project ? { id: project.id, code: project.code, stage: project.stage === 'on_hold' ? project.held_from ?? 'on_hold' : project.stage } : null,
      invoices: { issued: inv.length, outstanding: inv.some((i) => i.outstanding > 0), paid: inv.some((i) => i.outstanding <= 0) },
      openTickets: ticketsOf(c.id).length,
      feedback: feedbackOf(c.id).length,
    };
    const action = nextAction(snap, user.perms);
    return { customer: c, snap, action, journey: journey(snap, action) };
  });
}
const card = (a: Assessed) => ({
  customer: { id: a.customer.id, name: a.snap.customer.name, status: a.customer.status, is_customer: !!a.customer.is_customer, phone: a.customer.phone ?? null, city: a.customer.city ?? null, business_category: a.customer.business_category ?? null },
  action: a.action, journey: { current: a.journey.current, percent: a.journey.percent },
  today: a.action.owner === 'me' && (a.action.category === 'today' || a.action.priority === 'urgent' || (!!a.action.due && a.action.due <= a.snap.today)),
});
/** Optional page size (1–500) from the query string; undefined when not given. */
const pageSize = (v: unknown) => (v === undefined || v === '' ? undefined : Math.min(500, Math.max(1, Math.floor(Number(v)) || 50)));
const mine = (user: User) => find('customers', { assigned_to: user.id }, { projection: CUSTOMER_PROJECTION, sort: { updated_at: -1 } });

/* ---------------- home: what should I do now? ---------------- */
salesAssist.get('/sp/home', portal, h(async (req) => {
  const me = req.user;
  const d = today();
  const customers = await mine(me);
  const ids = customers.map((c) => c.id);
  const names = new Map(customers.map((c) => [c.id, c]));
  const weekStart = istStart(addDays(d, -6));
  // Everything below depends only on the customer list, so it is loaded in parallel.
  const [assessed, open, drafts, recent, unread, wVisits, wFollowups, wLeads, wConversations] = await Promise.all([
    assess(customers, me),
    find('followups', { assigned_to: me.id, done_at: null, customer_id: { $in: ids }, due_date: { $lte: addDays(d, 7) } }, { sort: { due_date: 1 }, limit: 50 }),
    find('visits', { employee_id: me.id, status: 'draft', customer_id: { $in: ids } }, { sort: { updated_at: -1 }, limit: 20, projection: { id: 1, customer_id: 1, steps: 1, review_status: 1, updated_at: 1 } }),
    find('activities', { user_id: me.id }, { sort: { id: -1 }, limit: 8, projection: { id: 1, customer_id: 1, type: 1, summary: 1, created_at: 1 } }).then((r) => attach(r, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name')),
    count('notifications', { user_id: me.id, read_at: null }),
    count('visits', { employee_id: me.id, status: 'submitted', submitted_at: { $gte: weekStart } }),
    count('followups', { done_by: me.id, done_at: { $gte: weekStart } }),
    count('customers', { created_by: me.id, created_at: { $gte: weekStart } }),
    count('activities', { user_id: me.id, type: { $in: CONTACT_TYPES }, created_at: { $gte: weekStart } }),
  ]);
  const all = assessed.map(card).sort((a, b) => compareActions(a.action, b.action));
  const myTasks = all.filter((t) => t.action.owner === 'me');
  const fu = open.map((f) => ({ ...f, restaurant_name: names.get(f.customer_id)?.restaurant_name, phone: names.get(f.customer_id)?.phone, city: names.get(f.customer_id)?.city }));
  return {
    today: d,
    next: myTasks[0] ?? all[0] ?? null,
    counts: {
      customers: customers.filter((c) => c.is_customer).length,
      leads: customers.filter((c) => !c.is_customer && c.status !== 'lost').length,
      my_tasks: myTasks.length,
      today_tasks: all.filter((t) => t.today).length,
      overdue: fu.filter((f) => f.due_date < d).length,
      due_today: fu.filter((f) => f.due_date === d).length,
      waiting_admin: all.filter((t) => t.action.owner === 'admin').length,
      unread,
    },
    visits: drafts.map((v) => ({ id: v.id, customer_id: v.customer_id, name: names.get(v.customer_id)?.restaurant_name, city: names.get(v.customer_id)?.city, percent: progress(v.steps).percent, review_status: v.review_status, updated_at: v.updated_at })),
    followups: fu,
    waiting_for_me: myTasks.slice(1, 7),
    awaiting_admin: all.filter((t) => t.action.owner === 'admin' || t.action.owner === 'team').slice(0, 6),
    leads: all.filter((t) => !t.customer.is_customer && t.customer.status !== 'lost').slice(0, 6),
    recent,
    week: { visits: wVisits, followups: wFollowups, leads: wLeads, conversations: wConversations },
  };
}));

/* ---------------- task center: one calculated next action per customer ---------------- */
salesAssist.get('/sp/tasks', portal, h(async (req) => {
  const rows = (await assess(await mine(req.user), req.user)).map(card).sort((a, b) => compareActions(a.action, b.action));
  // Counts for every category, so the screen can show all tabs while loading only one page of cards.
  const inCat = (t: ReturnType<typeof card>, c: string) => (c === 'today' ? t.today : t.action.category === c && !t.today);
  const counts = Object.fromEntries(TASK_CATEGORIES.map((c) => [c, rows.filter((t) => inCat(t, c)).length]));
  const cat = typeof req.query.cat === 'string' && (TASK_CATEGORIES as readonly string[]).includes(req.query.cat) ? req.query.cat : null;
  const limit = pageSize(req.query.limit);
  // Without ?cat / ?limit the full list is returned exactly as before (compatible with older app versions).
  const tasks = cat ? rows.filter((t) => inCat(t, cat)) : rows;
  return { today: today(), counts, total: tasks.length, tasks: limit ? tasks.slice(0, limit) : tasks };
}));

/* ---------------- my customers with stage and next action ---------------- */
salesAssist.get('/sp/my-customers', portal, h(async (req) => {
  const filter: any = { assigned_to: req.user.id };
  if (req.query.kind === 'customer') filter.is_customer = true;
  if (req.query.kind === 'lead') { filter.is_customer = false; filter.status = { $ne: 'lost' }; }
  if (req.query.kind === 'lost') filter.status = 'lost';
  const s = String(req.query.search ?? '').trim().slice(0, 100);
  if (s) { const rx = new RegExp(escapeRegex(s), 'i'); filter.$or = ['restaurant_name', 'business_name', 'owner_name', 'contact_person', 'phone', 'city'].map((k) => ({ [k]: rx })); }
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const skip = Math.max(0, Math.min(10_000, Number(req.query.skip) || 0));
  const total = await count('customers', filter);
  const rows = await find('customers', filter, { sort: { updated_at: -1, id: -1 }, skip, limit, projection: CUSTOMER_PROJECTION });
  return { total, skip, limit, rows: (await assess(rows, req.user)).map(card) };
}));

/* ---------------- customer workspace: complete lifecycle of one authorised customer ---------------- */
salesAssist.get('/sp/customers/:id/workspace', portal, h(async (req) => {
  const u = req.user;
  const c = await customerFor(u, req.params.id);
  const [a] = await assess([c], u);
  const money = can(u, 'quotation.view');
  const finance = can(u, 'invoice.view');
  const of = (table: string, extra: any = {}, sort: any = { id: -1 }, projection?: any) => find(table, { customer_id: c.id, ...extra }, { sort, projection });
  const invoicesRaw = await invoiceView(await of('invoices', { status: { $in: ['issued'] } }));
  const project = (await of('projects', { stage: { $ne: 'cancelled' } }, { id: -1 }, { id: 1, code: 1, name: 1, stage: 1, held_from: 1, target_date: 1, delivered_at: 1, cycle: 1, created_at: 1, handover_at: 1 }))[0] ?? null;
  const comms = await of('comm_outbox', {}, { id: -1 }, { id: 1, event: 1, channel: 1, status: 1, subject: 1, created_at: 1, sent_at: 1, delivered_at: 1, test: 1 });
  const p = providers();
  const activities = await attach(await find('activities', { customer_id: c.id }, { sort: { id: -1 }, limit: 300, projection: { id: 1, type: 1, summary: 1, created_at: 1, user_id: 1 } }), 'users', 'user_id', 'name', 'user_name');
  // Timeline = persisted activity history + messages the system recorded for this customer. Nothing is reconstructed.
  const timeline = [
    ...activities.map((x) => ({ at: x.created_at, kind: x.type, title: x.summary, actor: x.user_name ?? null })),
    ...comms.filter((m) => m.channel !== 'portal').map((m) => ({ at: m.sent_at ?? m.created_at, kind: 'message', title: `${m.channel === 'email' ? 'Email' : 'WhatsApp'}: ${m.subject ?? m.event} — ${m.status}`, actor: 'System' })),
  ].sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());
  let assignments = await find('customer_assignments', { customer_id: c.id }, { sort: { id: -1 } });
  assignments = await attach(await attach(assignments, 'users', 'from_user', 'name', 'from_name'), 'users', 'to_user', 'name', 'to_name');
  return {
    customer: { ...c, assigned_name: await userName(c.assigned_to), created_by_name: await userName(c.created_by) },
    mine: c.assigned_to === u.id,
    action: a.action, journey: a.journey, snapshot: a.snap,
    workflow: await workflowState(c),
    visits: (await attach(await of('visits', {}, { id: -1 }, { id: 1, status: 1, cycle: 1, reference: 1, review_status: 1, review_note: 1, steps: 1, created_at: 1, submitted_at: 1, employee_id: 1 }), 'users', 'employee_id', 'name', 'employee_name')).map((v) => ({ ...v, progress: progress(v.steps) })),
    followups: (await attach(await of('followups'), 'users', 'assigned_to', 'name', 'assigned_name')).sort((x, y) => (x.done_at ? 1 : 0) - (y.done_at ? 1 : 0) || String(x.due_date).localeCompare(String(y.due_date))),
    requirements: await of('requirements', { active: true }, { cycle: -1, id: 1 }, { id: 1, code: 1, title: 1, kind: 1, need: 1, priority: 1, feasibility: 1, approval_status: 1, cycle: 1 }),
    crds: await of('crds', {}, { version: -1 }, { id: 1, version: 1, cycle: 1, status: 1, created_at: 1, approved_at: 1 }),
    quotations: money ? await of('quotations', {}, { id: -1 }, { id: 1, number: 1, version: 1, title: 1, status: 1, total: 1, valid_until: 1, sent_at: 1, accepted_at: 1, superseded: 1, cycle: 1 }) : null,
    agreements: money ? await of('agreements', {}, { id: -1 }, { id: 1, status: 1, signatory: 1, signed_on: 1, created_at: 1, quotation_id: 1, note: 1 }) : null,
    customer_responses: await of('customer_approvals', {}, { id: -1 }, { id: 1, entity_type: 1, entity_id: 1, decision: 1, note: 1, created_at: 1 }),
    billing: finance
      ? { detail: true, invoices: invoicesRaw.map((i) => ({ id: i.id, number: i.number, total: i.total, paid: i.paid, outstanding: i.outstanding, due_date: i.due_date, payment_status: i.payment_status })),
          payments: await of('payments', {}, { id: -1 }, { id: 1, amount: 1, method: 1, paid_on: 1, verification: 1, invoice_id: 1 }) }
      // Without finance permission only the coarse state is shown (no amounts).
      : { detail: false, issued: a.snap.invoices.issued, outstanding: a.snap.invoices.outstanding, paid: a.snap.invoices.paid },
    project: project && { ...project, milestones: await find('milestones', { project_id: project.id }, { sort: { id: 1 }, projection: { id: 1, title: 1, done: 1, due: 1 } }) },
    tickets: await of('tickets', {}, { id: -1 }, { id: 1, title: 1, status: 1, priority: 1, created_at: 1 }),
    documents: (await attach(await of('attachments', {}, { id: -1 }, { id: 1, filename: 1, mime: 1, entity_type: 1, category: 1, label: 1, uploaded_at: 1, uploaded_by: 1, size: 1 }), 'users', 'uploaded_by', 'name', 'uploaded_by_name'))
      .filter((x: any) => money || finance || !['quotation', 'agreement', 'invoice'].includes(x.entity_type)),
    comms: { email: p.email, whatsapp: p.whatsapp, test_mode: p.testMode, messages: comms },
    timeline,
    assignments: assignments.map(({ customer_id, ...r }) => r),
    can: { quotation_manage: can(u, 'quotation.manage'), agreement_manage: can(u, 'agreement.manage'), handover_manage: can(u, 'handover.manage'), crd_manage: can(u, 'crd.manage'), invoice_view: finance, quotation_view: money },
  };
}));

/* ---------------- record a conversation (call / meeting / message) ---------------- */
const OUTCOMES = ['reached', 'no_answer', 'interested', 'not_interested', 'call_back', 'info'] as const;
const EARLY = ['new', 'contacted', 'interested', 'meeting_scheduled'];
salesAssist.post('/sp/customers/:id/log', portal, h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id);
  if (c.assigned_to !== req.user.id) throw forbidden(); // only the current owner works the customer
  const channel = ['call', 'meeting', 'message', 'email'].includes(req.body?.channel) ? req.body.channel : 'call';
  const outcome = (OUTCOMES as readonly string[]).includes(req.body?.outcome) ? req.body.outcome as (typeof OUTCOMES)[number] : 'info';
  const note = outcome === 'not_interested' ? text(req.body?.text, 'Reason', 'কারণ', 500) : optText(req.body?.text, 500);
  const next = req.body?.next_date ? String(req.body.next_date) : null;
  if (next && (!isDate(next) || next < today())) throw bad('Choose today or a future date for the next follow-up.', 'পরের follow-up-এর জন্য আজ বা পরের তারিখ দিন।');
  if (outcome === 'call_back' && !next) throw bad('Choose when to call back.', 'কবে আবার call করবেন বেছে নিন।');

  const words: Record<string, string> = { reached: 'spoke with the customer', no_answer: 'no answer', interested: 'customer is interested', not_interested: 'customer is not interested', call_back: 'asked to call back later', info: 'note' };
  const label: Record<string, string> = { call: 'Call', meeting: 'Meeting', message: 'Message', email: 'Email' };
  await activity(c.id, channel, `${label[channel]} — ${words[outcome]}${note ? `: ${note}` : ''}`, req.user.id);

  // Early lead statuses only; everything later is driven by records and Admin decisions.
  const to = outcome === 'not_interested' ? 'lost' : outcome === 'interested' ? 'interested' : ['reached', 'call_back'].includes(outcome) ? 'contacted' : null;
  let status = c.status;
  if (to && EARLY.includes(c.status) && to !== c.status && !(to === 'contacted' && c.status !== 'new')) {
    status = to;
    await update('customers', c.id, { status, status_reason: to === 'lost' ? note : c.status_reason ?? null, updated_at: new Date(), updated_by: req.user.id });
    await activity(c.id, 'status', `Status: ${labelOf(LEAD_STATUS, c.status)[0]} → ${labelOf(LEAD_STATUS, to)[0]}`, req.user.id);
    await audit(req, 'customer.status', 'customer', c.id, { from: c.status, to, via: 'conversation' });
  }
  if (next) {
    await insert('followups', { customer_id: c.id, due_date: next, assigned_to: c.assigned_to, note: optText(req.body?.next_note, 300) ?? (outcome === 'call_back' ? 'Call back' : 'Follow-up'), created_by: req.user.id });
    const first = await one('followups', { customer_id: c.id, done_at: null }, { sort: { due_date: 1 } });
    await update('customers', c.id, { followup_date: first?.due_date ?? next });
    await activity(c.id, 'followup_set', `Follow-up on ${next}`, req.user.id);
  }
  await audit(req, 'customer.conversation', 'customer', c.id, { channel, outcome, next });
  return { ok: true, status };
})));

/* ---------------- ask Admin for help (approval, revision, problem) ---------------- */
salesAssist.post('/sp/customers/:id/help', portal, h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id);
  const message = text(req.body?.message, 'Message', 'বার্তা', 1000);
  const topics = ['approval', 'revision', 'pricing', 'technical', 'other'];
  const topic = topics.includes(req.body?.topic) ? req.body.topic : 'other';
  const roles = (await find('role_permissions', { permission: 'sales.review' }, { projection: { role: 1 } })).map((r) => r.role);
  const reviewers = (await find('users', { active: true, role: { $in: roles }, id: { $ne: req.user.id } }, { projection: { id: 1 } })).map((x) => x.id);
  await notify(reviewers, 'sales_help', [`${req.user.name} needs help with ${c.restaurant_name} (${topic}): ${message.slice(0, 120)}`, `${c.restaurant_name}-এর জন্য ${req.user.name} সাহায্য চান (${topic}): ${message.slice(0, 120)}`], `/customers/${c.id}`);
  await activity(c.id, 'help_request', `Asked Admin for help (${topic}): ${message}`, req.user.id);
  await audit(req, 'sales.help_request', 'customer', c.id, { topic });
  return { ok: true, notified: reviewers.length };
})));

/* ---------------- smart follow-up assistant ---------------- */
salesAssist.get('/sp/followups', portal, h(async (req) => {
  const me = req.user;
  const d = today();
  const customers = await mine(me);
  const byId = new Map(customers.map((c) => [c.id, c]));
  const ids = customers.map((c) => c.id);
  // Assessment, open follow-ups and each customer's latest activity are independent: load them in parallel.
  const [assessed, open, latest] = await Promise.all([
    assess(customers, me),
    find('followups', { assigned_to: me.id, done_at: null, customer_id: { $in: ids } }, { sort: { due_date: 1, id: 1 }, limit: 2000 }),
    // Exactly one (the newest) activity per customer, using the { customer_id, id } index.
    (async () => (await col('activities')).aggregate([
      { $match: { customer_id: { $in: ids } } }, { $sort: { customer_id: 1, id: -1 } },
      { $group: { _id: '$customer_id', summary: { $first: '$summary' }, created_at: { $first: '$created_at' }, type: { $first: '$type' } } },
    ]).toArray())(),
  ]);
  const actionOf = new Map(assessed.map((x) => [x.customer.id, x.action]));
  const lastByCustomer = new Map<number, any>(latest.map((x) => [x._id as number, { customer_id: x._id, summary: x.summary, created_at: x.created_at, type: x.type }]));
  const row = (f: any) => {
    const c = byId.get(f.customer_id);
    return { id: f.id, customer_id: f.customer_id, name: c?.restaurant_name, phone: c?.phone ?? null, city: c?.city ?? null, due_date: f.due_date, note: f.note ?? null,
      last: lastByCustomer.get(f.customer_id) ?? null, action: actionOf.get(f.customer_id) ?? null };
  };
  const rows = open.map(row);
  const waiting = (owners: string[]) => assessed.filter((x) => owners.includes(x.action.owner)).map(card);
  const done = await attach(await find('followups', { done_by: me.id, done_at: { $ne: null } }, { sort: { done_at: -1 }, limit: 30 }), 'customers', 'customer_id', 'restaurant_name', 'name');
  const groups = {
    overdue: rows.filter((f) => f.due_date < d),
    today_list: rows.filter((f) => f.due_date === d),
    upcoming: rows.filter((f) => f.due_date > d),
    waiting_customer: waiting(['customer']),
    waiting_admin: waiting(['admin', 'team']),
    completed: done.map((f) => ({ id: f.id, customer_id: f.customer_id, name: f.name, due_date: f.due_date, done_at: f.done_at, outcome: f.outcome })),
  };
  // ?limit=N returns at most N items per group (counts stay complete); without it everything is returned as before.
  const limit = pageSize(req.query.limit);
  const counts = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]));
  return { today: d, counts, ...(limit ? Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.slice(0, limit)])) : groups) };
}));

/** A follow-up the caller may act on: open, on a customer they can see, and theirs (or they own the customer). */
async function myFollowup(user: User, id: unknown) {
  const f = await one('followups', { id: idOf(id) });
  if (!f) throw notFound();
  const c = await customerFor(user, f.customer_id);
  if (f.assigned_to !== user.id && c.assigned_to !== user.id && !can(user, 'customers.assign')) throw forbidden();
  if (f.done_at) throw conflict('This follow-up is already completed.', 'এই follow-up আগেই শেষ হয়েছে।');
  return { f, c };
}
async function syncFollowupDate(customerId: number) {
  const first = await one('followups', { customer_id: customerId, done_at: null }, { sort: { due_date: 1 } });
  await update('customers', customerId, { followup_date: first?.due_date ?? null });
}
salesAssist.post('/sp/followups/:id/reschedule', portal, h(async (req) => tx(async () => {
  const { f, c } = await myFollowup(req.user, req.params.id);
  const due = String(req.body?.due_date ?? '');
  if (!isDate(due) || due < today()) throw bad('Choose today or a future date.', 'আজ বা পরের তারিখ দিন।');
  const reason = optText(req.body?.reason, 300);
  if (!(await updateWhere('followups', { id: f.id, done_at: null }, { due_date: due, note: reason ? `${f.note ? f.note + ' · ' : ''}${reason}`.slice(0, 500) : f.note }))) throw conflict('Already completed.', 'আগেই শেষ হয়েছে।');
  await syncFollowupDate(c.id);
  await activity(c.id, 'followup_set', `Follow-up moved from ${f.due_date} to ${due}${reason ? ` (${reason})` : ''}`, req.user.id);
  await audit(req, 'followup.reschedule', 'customer', c.id, { followup: f.id, from: f.due_date, to: due });
  return { ok: true };
})));
salesAssist.post('/sp/followups/:id/complete', portal, h(async (req) => tx(async () => {
  const { f, c } = await myFollowup(req.user, req.params.id);
  const outcome = text(req.body?.outcome, 'Outcome', 'ফলাফল', 500);
  const next = req.body?.next_date ? String(req.body.next_date) : null;
  if (next && (!isDate(next) || next < today())) throw bad('Choose today or a future date for the next follow-up.', 'পরের follow-up-এর জন্য আজ বা পরের তারিখ দিন।');
  // Only one person can complete it: the update applies only while it is still open.
  if (!(await updateWhere('followups', { id: f.id, done_at: null }, { done_at: new Date(), done_by: req.user.id, outcome }))) throw conflict('Already completed.', 'আগেই শেষ হয়েছে।');
  await activity(c.id, 'followup_done', `Follow-up done: ${outcome}`, req.user.id);
  if (next) {
    await insert('followups', { customer_id: c.id, due_date: next, assigned_to: c.assigned_to ?? req.user.id, note: optText(req.body?.next_note, 300) ?? 'Follow-up', created_by: req.user.id });
    await activity(c.id, 'followup_set', `Follow-up on ${next}`, req.user.id);
  }
  await syncFollowupDate(c.id);
  await audit(req, 'followup.done', 'customer', c.id, { followup: f.id, next });
  return { ok: true };
})));

/* ---------------- personal performance (real records only) ---------------- */
salesAssist.get('/sp/performance', portal, h(async (req) => {
  const me = req.user.id;
  const d = today();
  const weeks = 8;
  // Weeks start on Monday (India time).
  const dow = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const thisMonday = addDays(d, -dow);
  const starts = Array.from({ length: weeks }, (_, i) => addDays(thisMonday, -7 * (weeks - 1 - i)));
  const since = istStart(starts[0]);
  const monthStart = istStart(d.slice(0, 8) + '01');
  const owned = (await find('customers', { assigned_to: me }, { projection: { id: 1 } })).map((c) => c.id);
  const [leads, conversations, visits, followups, sent, converted, payments] = await Promise.all([
    find('customers', { created_by: me, created_at: { $gte: since } }, { projection: { created_at: 1 } }),
    find('activities', { user_id: me, type: { $in: CONTACT_TYPES }, created_at: { $gte: since } }, { projection: { created_at: 1, customer_id: 1 } }),
    find('visits', { employee_id: me, status: 'submitted', submitted_at: { $gte: since } }, { projection: { id: 1, submitted_at: 1 } }),
    find('followups', { done_by: me, done_at: { $gte: since } }, { projection: { done_at: 1 } }),
    find('quotations', { customer_id: { $in: owned }, sent_at: { $gte: since } }, { projection: { sent_at: 1 } }),
    find('customers', { assigned_to: me, converted_at: { $gte: since } }, { projection: { converted_at: 1 } }),
    find('payments', { customer_id: { $in: owned }, created_at: { $gte: since } }, { projection: { created_at: 1 } }),
  ]);
  const withReqs = new Set(await (await col('requirements')).distinct('visit_id', { visit_id: { $in: visits.map((v) => v.id) } }));
  const series = (rows: any[], field: string) => starts.map((s, i) => {
    const from = istStart(s).getTime(); const to = i + 1 < starts.length ? istStart(starts[i + 1]).getTime() : Infinity;
    return rows.filter((r) => { const t = new Date(r[field]).getTime(); return t >= from && t < to; }).length;
  });
  const inMonth = (rows: any[], field: string) => rows.filter((r) => new Date(r[field]) >= monthStart).length;
  const metric = (rows: any[], field: string) => { const s = series(rows, field); return { week: s[s.length - 1], last_week: s[s.length - 2], month: inMonth(rows, field), series: s }; };
  return {
    weeks: starts,
    metrics: {
      leads_created: metric(leads, 'created_at'),
      customers_contacted: { ...metric(conversations, 'created_at'), month_unique: new Set(conversations.filter((r) => new Date(r.created_at) >= monthStart).map((r) => r.customer_id)).size },
      visits_completed: metric(visits, 'submitted_at'),
      requirements_submitted: metric(visits.filter((v) => withReqs.has(v.id)), 'submitted_at'),
      proposals_shared: metric(sent, 'sent_at'),
      customers_converted: metric(converted, 'converted_at'),
      payments_verified: metric(payments, 'created_at'),
      followups_completed: metric(followups, 'done_at'),
    },
    overdue_now: await count('followups', { assigned_to: me, done_at: null, due_date: { $lt: d }, customer_id: { $in: owned } }),
  };
}));

/* ---------------- first-time onboarding (stored per employee, so it follows them to any phone) ---------------- */
salesAssist.put('/sp/onboarding', portal, h(async (req) => {
  const done = req.body?.done === true;
  await (await col('users')).updateOne({ id: req.user.id }, { $set: { onboarded_at: done ? new Date() : null, updated_at: new Date() } });
  await audit(req, done ? 'onboarding.completed' : 'onboarding.reset', 'user', req.user.id);
  return { ok: true, onboarded_at: done ? new Date().toISOString() : null };
}));
