/** One approval engine for every gate. Each type has an effect that runs inside the same transaction. */
import { Router, type Request } from 'express';
import { attach, col, find, insert, json, one, tx, update, updateWhere } from './db';
import { AppError, activity, addToTeam, attachmentFor, audit, bad, conflict, customerFor, h, idOf, notFound, notify, optText, usersWithRole, visibleFilter, type User } from './lib';
import { APPROVAL_TYPES, labelOf, type L } from '../shared/core';
import { handoverChecklist, releaseBlockers, deliveryChecklist } from './rules';
import { refreshRequirementSnapshot } from './routes/crd';
import { convert } from './routes/crm';
import { emit } from './comms';
const inr = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

interface NewApproval { type: string; entity_type: string; entity_id: number; customer_id: number; title: string; previous_status?: string; new_status?: string; requested_by?: number; attachment_id?: number | null }

export async function requestApproval(req: Request, a: NewApproval) {
  if (await one('approvals', { type: a.type, entity_type: a.entity_type, entity_id: a.entity_id, decision: 'pending' }))
    throw conflict('This approval is already waiting for a decision.', 'এই অনুমোদন আগে থেকেই অপেক্ষায় আছে।');
  const row = await insert('approvals', { ...a, requested_by: a.requested_by ?? req.user.id });
  const rule = await one('approval_rules', { type: a.type });
  const approvers = (await usersWithRole(...rule!.approver_roles)).filter((id) => rule!.allow_self || id !== row.requested_by);
  const label = labelOf(APPROVAL_TYPES, a.type);
  await notify(approvers, 'approval_pending', [`${label[0]} needed: ${a.title}`, `${label[1]} দরকার: ${a.title}`], '/approvals', `appr-${row.id}`);
  await audit(req, 'approval.request', a.entity_type, a.entity_id, { approval: row.id, type: a.type });
  return row;
}

async function canDecide(u: User, a: any): Promise<true | L> {
  const rule = await one('approval_rules', { type: a.type });
  if (!rule!.approver_roles.includes(u.role) && u.role !== 'super_admin') return ['Your role cannot decide this approval.', 'আপনার role এই অনুমোদন দিতে পারে না।'];
  if (a.requested_by === u.id && !rule!.allow_self) return ['You cannot approve your own request.', 'নিজের অনুরোধ নিজে অনুমোদন করা যায় না।'];
  return true;
}

const effects: Record<string, (req: Request, a: any, ok: boolean) => Promise<string>> = {
  async crd_review(req, a, ok) {
    const status = ok ? 'feasibility_review' : 'draft';
    await update('crds', a.entity_id, { status, updated_at: new Date(), updated_by: req.user.id });
    if (ok) await requestApproval(req, { type: 'feasibility', entity_type: 'crd', entity_id: a.entity_id, customer_id: a.customer_id, title: a.title, previous_status: status, new_status: 'customer_review', requested_by: a.requested_by });
    return status;
  },
  async feasibility(req, a, ok) {
    const crd = await one('crds', { id: a.entity_id });
    if (ok) {
      const pending = await find('requirements', { customer_id: crd!.customer_id, cycle: crd!.cycle, active: true, need: 'required', feasibility: { $in: ['not_assessed', 'not_feasible'] } }, { projection: { code: 1, feasibility: 1 } });
      if (pending.length) throw bad(`Assess every required requirement first. Not assessed or not feasible: ${pending.map((r) => r.code).join(', ')}`, `আগে সব দরকারি চাহিদা যাচাই করুন। বাকি বা সম্ভব নয়: ${pending.map((r) => r.code).join(', ')}`);
      await refreshRequirementSnapshot(crd!);
    }
    const status = ok ? 'customer_review' : 'draft';
    await update('crds', a.entity_id, { status, updated_at: new Date(), updated_by: req.user.id });
    if (ok) await emit('crd_ready', crd!.customer_id, { reference: crd!.version }, `crd_ready:${crd!.id}`);
    return status;
  },
  async quotation(req, a, ok) { return quoteDecision(req, a, ok); },
  async discount(req, a, ok) { return quoteDecision(req, a, ok); },
  async agreement(req, a, ok) {
    const status = ok ? 'accepted' : 'rejected';
    await update('agreements', a.entity_id, { status });
    if (ok) {
      await convert(a.customer_id, req.user.id);
      await emit('agreement_signed', a.customer_id, {}, `agreement_signed:${a.entity_id}`);
      await emit('customer_welcome', a.customer_id, {}, `customer_welcome:${a.customer_id}`);
      await notify([...(await usersWithRole('pm', 'super_admin')), a.requested_by], 'customer_accepted', [`Agreement approved: ${a.title}. Create the project handover.`, `Agreement অনুমোদিত: ${a.title}। Project handover তৈরি করুন।`], `/customers/${a.customer_id}`);
    }
    return status;
  },
  async handover(req, a, ok) {
    if (!ok) return 'not_started';
    const p = await one('projects', { id: a.entity_id });
    const missing = (await handoverChecklist(p)).filter((i) => i.mandatory && !i.met);
    if (missing.length) throw bad(`Handover conditions are no longer met: ${missing.map((m) => m.label[0]).join(', ')}`, `Handover-এর শর্ত পূরণ নেই: ${missing.map((m) => m.label[1]).join(', ')}`);
    await update('projects', p.id, { stage: 'planning', handover_at: new Date(), updated_at: new Date(), updated_by: req.user.id });
    await emit('project_started', p.customer_id, { project: p.name }, `project_started:${p.id}`);
    await addToTeam(p.customer_id, p.pm_id, p.tl_id, p.developer_id);
    await notify([p.pm_id, p.tl_id, p.developer_id], 'project_assigned', [`Project assigned: ${p.code}`, `নতুন project পেলেন: ${p.code}`], `/projects/${p.id}`);
    return 'planning';
  },
  async change_request(req, a, ok) {
    const status = ok ? 'customer_review' : 'rejected';
    const cr = await one('change_requests', { id: a.entity_id });
    await update('change_requests', cr!.id, { status, history: json([...cr!.history, { at: new Date(), by: req.user.name, to: status, note: 'management decision' }]), updated_at: new Date(), updated_by: req.user.id });
    return status;
  },
  async release(req, a, ok) {
    if (!ok) return 'approved';
    const p = await one('projects', { id: a.entity_id });
    if (p.stage !== 'approved') throw conflict('The project is no longer in the Approved stage.', 'Project আর “অনুমোদিত” ধাপে নেই।');
    const blockers = await releaseBlockers(p);
    if (blockers.length) throw bad(blockers.map((b) => b[0]).join('; '), blockers.map((b) => b[1]).join('; '));
    await update('projects', p.id, { stage: 'ready_for_deployment', updated_at: new Date(), updated_by: req.user.id });
    await notify([p.pm_id, ...(await usersWithRole('support'))], 'delivery_pending', [`Ready for delivery: ${p.code}`, `Delivery-র জন্য তৈরি: ${p.code}`], `/projects/${p.id}`);
    return 'ready_for_deployment';
  },
  async delivery_acceptance(req, a, ok) {
    if (!ok) return 'ready_for_deployment';
    const p = await one('projects', { id: a.entity_id });
    const missing = (await deliveryChecklist(p)).filter((i) => !i.met);
    if (p.stage !== 'ready_for_deployment' || missing.length) throw bad('The delivery checklist is not complete.', 'Delivery checklist সম্পূর্ণ নয়।');
    await update('projects', p.id, { stage: 'delivered', delivered_at: new Date(), delivery: json({ ...p.delivery, acceptance_status: 'accepted' }), updated_at: new Date(), updated_by: req.user.id });
    await activity(p.customer_id, 'delivered', `Project ${p.code} delivered`, req.user.id);
    await emit('delivery_completed', p.customer_id, { project: p.name }, `delivery_completed:${p.id}`);
    return 'delivered';
  },
  async invoice(req, a, ok) {
    const status = ok ? 'issued' : 'draft';
    await update('invoices', a.entity_id, { status, updated_at: new Date(), updated_by: req.user.id });
    if (ok) {
      const inv = await one('invoices', { id: a.entity_id });
      const vars = { reference: inv.number, amount: inr(inv.total), date: inv.due_date };
      await emit('invoice_generated', inv.customer_id, vars, `invoice_generated:${inv.id}`);
      await emit('payment_instructions', inv.customer_id, vars, `payment_instructions:${inv.id}`);
    }
    return status;
  },
};

async function quoteDecision(req: Request, a: any, ok: boolean) {
  let status = 'pending_approval';
  if (!ok) {
    status = 'draft';
    await (await col('approvals')).updateMany({ entity_type: 'quotation', entity_id: a.entity_id, decision: 'pending', id: { $ne: a.id } }, { $set: { decision: 'rejected', decided_by: req.user.id, decided_at: new Date(), comments: 'Closed because a related approval was rejected' } });
  } else if (!(await one('approvals', { entity_type: 'quotation', entity_id: a.entity_id, decision: 'pending', id: { $ne: a.id } }))) status = 'approved';
  await update('quotations', a.entity_id, { status, updated_at: new Date(), updated_by: req.user.id });
  return status;
}

export const approvals = Router();
approvals.get('/approvals', h(async (req) => {
  const decision = ['pending', 'approved', 'rejected'].includes(String(req.query.status)) ? String(req.query.status) : 'pending';
  let rows = await find('approvals', { ...(await visibleFilter(req.user)), decision }, { sort: { id: -1 }, limit: 100 });
  rows = await attach(rows, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name');
  rows = await attach(rows, 'users', 'requested_by', 'name', 'requested_by_name');
  rows = await attach(rows, 'users', 'decided_by', 'name', 'decided_by_name');
  const rules = await find('approval_rules');
  return rows.flatMap((a) => {
    const rule = rules.find((r) => r.type === a.type)!;
    const eligible = rule.approver_roles.includes(req.user.role) || req.user.role === 'super_admin';
    if (!eligible && a.requested_by !== req.user.id) return [];
    return [{ ...a, can_decide: decision === 'pending' && eligible && (rule.allow_self || a.requested_by !== req.user.id) }];
  });
}));

approvals.post('/approvals/:id/decide', h(async (req) => tx(async () => {
  const a = await one('approvals', { id: idOf(req.params.id) });
  if (!a) throw notFound();
  const allowed = await canDecide(req.user, a);
  if (allowed !== true) throw new AppError(403, 'forbidden', allowed);
  await customerFor(req.user, a.customer_id);
  if (a.decision !== 'pending') throw conflict('This approval was already decided.', 'এই অনুমোদনের সিদ্ধান্ত আগেই হয়ে গেছে।');
  if (!['approved', 'rejected'].includes(req.body.decision)) throw bad('Choose approve or reject.', 'অনুমোদন বা বাতিল বেছে নিন।');
  const ok = req.body.decision === 'approved';
  const comments = optText(req.body.comments, 2000);
  if (!ok && !comments) throw bad('Say why it is rejected.', 'কেন বাতিল করছেন লিখুন।');
  const attachment = await attachmentFor(a.customer_id, req.body.attachment_id, false);
  const newStatus = await effects[a.type](req, a, ok);
  if (!(await updateWhere('approvals', { id: a.id, decision: 'pending' }, { decision: req.body.decision, decided_by: req.user.id, decided_at: new Date(), comments, attachment_id: attachment ?? a.attachment_id, new_status: newStatus })))
    throw conflict('This approval was already decided.', 'এই অনুমোদনের সিদ্ধান্ত আগেই হয়ে গেছে।');
  const label = labelOf(APPROVAL_TYPES, a.type);
  await activity(a.customer_id, 'approval', `${label[0]} ${req.body.decision}: ${a.title}`, req.user.id);
  await audit(req, `approval.${req.body.decision}`, a.entity_type, a.entity_id, { approval: a.id, type: a.type, comments, new_status: newStatus });
  // The requester and the customer's salesperson (owner) both hear about the decision.
  const owner = (await one('customers', { id: a.customer_id }, { projection: { assigned_to: 1 } }))?.assigned_to;
  await notify([a.requested_by, owner], 'approval_decided', [`${label[0]} ${req.body.decision}: ${a.title}`, `${label[1]} — ${ok ? 'অনুমোদিত' : 'বাতিল'}: ${a.title}`], `/customers/${a.customer_id}`);
  return { ok: true, new_status: newStatus };
})));
