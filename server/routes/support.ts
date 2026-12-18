/** Support tickets, customer feedback (repeat business) and notifications. */
import { Router } from 'express';
import { addDays, attach, col, count, find, insert, one, tx, update } from '../db';
import { activeUser, activity, addToTeam, audit, bad, conflict, customerFor, h, idOf, need, notFound, notify, num, optText, pick, text, today, usersWithRole, visibleFilter, type User } from '../lib';
import { invoiceView } from './finance';
import { PRIORITY, TICKET_CATEGORY, TICKET_FLOW, TICKET_STATUS, isDate, labelOf } from '../../shared/core';
import { emit } from '../comms';

export const support = Router();

/** Adds the restaurant name and the assigned employee's name. */
export async function ticketNames(rows: any[]) {
  return attach(await attach(rows, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name'), 'users', 'assigned_to', 'name', 'assigned_name');
}
async function ticketFor(user: User, id: unknown, lock = false) {
  const t = await one('tickets', { id: idOf(id) });
  if (!t) throw notFound();
  await customerFor(user, t.customer_id);
  return t;
}
const due = (v: unknown) => { if (!v) return null; if (!isDate(String(v))) throw bad('Due date is not valid.', 'Due date সঠিক নয়।'); return String(v); };

support.get('/tickets', h(async (req) => {
  const filter: any = await visibleFilter(req.user);
  if (req.query.status) filter.status = String(req.query.status);
  return ticketNames(await find('tickets', filter, { sort: { id: -1 }, limit: 200 }));
}));
support.get('/tickets/:id', h(async (req) => {
  const t = await ticketFor(req.user, req.params.id);
  return {
    ...(await ticketNames([t]))[0],
    next: TICKET_FLOW[t.status],
    similar: await find('tickets', { customer_id: t.customer_id, category: t.category, id: { $ne: t.id } }, { sort: { id: -1 }, limit: 10, projection: { id: 1, title: 1, status: 1 } }),
    history: await attach(await find('audit_logs', { entity_type: 'ticket', entity_id: t.id }, { sort: { id: 1 }, projection: { action: 1, detail: 1, created_at: 1, user_id: 1 } }), 'users', 'user_id', 'name', 'user_name'),
    messages: await attach(await find('ticket_messages', { ticket_id: t.id }, { sort: { id: 1 } }), 'users', 'user_id', 'name', 'user_name'),
    attachments: await find('attachments', { entity_type: 'ticket', entity_id: t.id }, { projection: { id: 1, filename: 1, size: 1 } }),
  };
}));
support.post('/customers/:id/tickets', need('ticket.manage'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id);
  const assigned = req.body.assigned_to ? (await activeUser(req.body.assigned_to)).id : null;
  let project_id: number | null = null;
  if (req.body.project_id) {
    const p = await one('projects', { id: idOf(req.body.project_id), customer_id: c.id });
    if (!p) throw bad('That project belongs to another customer.', 'ওই project অন্য গ্রাহকের।');
    project_id = p.id;
  }
  const t = await insert('tickets', { customer_id: c.id, project_id, title: text(req.body.title, 'Title', 'শিরোনাম', 200), description: text(req.body.description, 'Description', 'বিবরণ'),
    category: pick(req.body.category, TICKET_CATEGORY, 'category'), priority: pick(req.body.priority, PRIORITY, 'priority'), assigned_to: assigned, due_date: due(req.body.due_date), status: assigned ? 'assigned' : 'open', created_by: req.user.id, updated_by: req.user.id });
  if (assigned) { await addToTeam(c.id, assigned); await notify([assigned], 'ticket_assigned', [`Ticket assigned: ${t.title}`, `Ticket পেলেন: ${t.title}`], `/tickets/${t.id}`); }
  await activity(c.id, 'ticket', `Support ticket #${t.id}: ${t.title}`, req.user.id);
  await audit(req, 'ticket.create', 'ticket', t.id);
  return { id: t.id };
})));
support.patch('/tickets/:id', need('ticket.manage'), h(async (req) => tx(async () => {
  const t = await ticketFor(req.user, req.params.id, true);
  if (t.status === 'closed') throw conflict('A closed ticket cannot be changed.', 'বন্ধ ticket বদলানো যায় না।');
  const b = req.body;
  const patch: any = {};
  if (b.assigned_to) {
    patch.assigned_to = (await activeUser(b.assigned_to)).id;
    await addToTeam(t.customer_id, patch.assigned_to);
    if (t.status === 'open') patch.status = 'assigned';
    await notify([patch.assigned_to], 'ticket_assigned', [`Ticket assigned: ${t.title}`, `Ticket পেলেন: ${t.title}`], `/tickets/${t.id}`);
  }
  if (b.priority) patch.priority = pick(b.priority, PRIORITY, 'priority');
  if (b.due_date !== undefined) patch.due_date = due(b.due_date);
  if (b.status && b.status !== t.status) {
    const status = pick<string>(b.status, TICKET_STATUS, 'status');
    if (!TICKET_FLOW[patch.status ?? t.status].includes(status)) throw conflict(`A ticket cannot move from “${labelOf(TICKET_STATUS, t.status)[0]}” to “${labelOf(TICKET_STATUS, status)[0]}”.`, 'Ticket এই ধাপে যেতে পারে না।');
    if (status === 'assigned' && !(patch.assigned_to ?? t.assigned_to)) throw bad('Choose who it is assigned to.', 'কাকে দেওয়া হল বেছে নিন।');
    if (status === 'resolved') { patch.resolution = text(b.resolution, 'Resolution', 'সমাধান'); patch.resolved_at = new Date(); }
    if (status === 'in_progress' && t.status === 'resolved') patch.resolved_at = null;
    patch.status = status;
    if (status === 'escalated') await notify(await usersWithRole('super_admin', 'pm', 'tech_lead'), 'ticket_escalated', [`Ticket escalated: ${t.title}`, `Ticket escalate হয়েছে: ${t.title}`], `/tickets/${t.id}`);
  }
  if (b.customer_feedback !== undefined) patch.customer_feedback = optText(b.customer_feedback, 2000);
  if (b.rating) patch.rating = Math.round(num(b.rating, 'Rating', { min: 1, max: 5 }));
  await update('tickets', t.id, { ...patch, updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'ticket.update', 'ticket', t.id, patch);
  if (patch.status === 'resolved') await emit('ticket_resolved', t.customer_id, { reference: t.id, detail: patch.resolution }, `ticket_resolved:${t.id}:${Date.now()}`);
  else if (patch.status && ['in_progress', 'waiting_customer', 'assigned'].includes(patch.status)) await emit('ticket_updated', t.customer_id, { reference: t.id, detail: patch.status.replace('_', ' ') }, `ticket_status:${t.id}:${patch.status}:${Date.now()}`);
  return { ok: true };
})));

support.post('/customers/:id/feedback', need('feedback.record'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  if (!c.is_customer) throw bad('Feedback is recorded for customers.', 'মতামত শুধু গ্রাহকের জন্য লেখা হয়।');
  const rating = Math.round(num(req.body.rating, 'Rating', { min: 1, max: 5 }));
  const newReq = req.body.new_requirement === true;
  if (newReq && !(await one('projects', { customer_id: c.id, cycle: c.cycle, stage: 'delivered' })))
    throw bad('The current project is not delivered yet. Record a new need as a change request on the project.', 'বর্তমান project এখনো delivery হয়নি। নতুন চাহিদা project-এ change request হিসেবে লিখুন।');
  await insert('feedback', { customer_id: c.id, rating, comment: optText(req.body.comment, 2000), new_requirement: newReq, recorded_by: req.user.id });
  if (newReq) {
    await update('customers', c.id, { cycle: c.cycle + 1, status: 'requirement_collection', updated_at: new Date(), updated_by: req.user.id });
    await activity(c.id, 'repeat_business', `New opportunity #${c.cycle + 1} opened. Earlier records are kept.`, req.user.id);
    await notify([c.assigned_to], 'new_requirement', [`New requirement from ${c.restaurant_name}`, `${c.restaurant_name}-এর নতুন চাহিদা`], `/customers/${c.id}`);
  }
  await activity(c.id, 'feedback', `Feedback recorded: ${rating}/5`, req.user.id);
  await audit(req, 'feedback.record', 'customer', c.id, { rating, new_requirement: newReq });
  return { ok: true };
})));

/** Just the unread count, for badges that refresh often (much cheaper than the full list). */
support.get('/notifications/unread', h(async (req) => ({ unread: await count('notifications', { user_id: req.user.id, read_at: null }) })));
support.get('/notifications', h(async (req) => ({
  unread: await count('notifications', { user_id: req.user.id, read_at: null }),
  rows: await find('notifications', { user_id: req.user.id }, { sort: { id: -1 }, limit: 50 }),
})));
support.post('/notifications/read', h(async (req) => {
  const n = await col('notifications');
  if (req.body?.id) await n.updateOne({ user_id: req.user.id, id: idOf(req.body.id) }, { $set: { read_at: new Date() } });
  else await n.updateMany({ user_id: req.user.id, read_at: null }, { $set: { read_at: new Date() } });
  return { ok: true };
}));

/** Date-driven reminders. Safe to run repeatedly: one reminder per item per day. */
export async function runReminders() {
  const d = today();
  for (const f of await attach(await find('followups', { done_at: null, due_date: { $lte: d } }), 'customers', 'customer_id', 'restaurant_name', 'restaurant_name'))
    await notify([f.assigned_to], 'followup_due', [`Follow-up due: ${f.restaurant_name}`, `Follow-up করার সময়: ${f.restaurant_name}`], `/customers/${f.customer_id}`, `fu-${f.id}-${new Date().toISOString().slice(0, 10)}`);
  for (const t of await find('tasks', { status: { $ne: 'done' }, assignee_id: { $ne: null }, due: { $ne: null, $lte: addDays(d, 1) } }))
    await notify([t.assignee_id], 'task_due', [`Task deadline: ${t.title}`, `Task-এর শেষ তারিখ: ${t.title}`], `/projects/${t.project_id}`, `task-${t.id}-${new Date().toISOString().slice(0, 10)}`);
  const finance = await usersWithRole('finance');
  for (const i of (await invoiceView(await find('invoices', { status: 'issued', due_date: { $lte: addDays(d, 3) } }))).filter((x) => x.outstanding > 0))
    await notify(finance, 'invoice_due', [`Invoice due: ${i.number}`, `Invoice-এর টাকা বাকি: ${i.number}`], `/invoices/${i.id}`, `inv-${i.id}-${new Date().toISOString().slice(0, 10)}`);
}
