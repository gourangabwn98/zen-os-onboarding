/** Customer Requirement Document with version history. */
import { Router } from 'express';
import { attach, col, find, insert, json, one, tx, update } from '../db';
import { activity, attachmentFor, audit, bad, conflict, customerFor, h, idOf, need, notFound, notify, optText, pick, text, usersWithRole, type User } from '../lib';
import { ANDROID_STATUS, CONFIRM_METHOD, FEASIBILITY, PRINTER_COMPAT, PRIORITY, VISIT_SECTIONS, labelOf } from '../../shared/core';
import { latestVisit } from '../rules';
import { requestApproval } from '../approvals';

export const crd = Router();
export const CRD_TEXT_KEYS = ['project_title', 'background', 'workflow', 'problems', 'solution', 'non_functional', 'integrations', 'migration', 'exclusions', 'dependencies', 'assumptions', 'risks', 'clarifications'];
export const ANDROID_STATEMENT = 'Planned architecture: one designated Admin Android device acts as the restaurant printer server. Waiter phones are never printer servers and never claim print jobs. Printer transport and model compatibility must be physically verified before availability is confirmed.';

const lines = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join('\n');
const tri = (v: unknown) => ({ yes: 'Yes', no: 'No', not_sure: 'Not sure' } as Record<string, string>)[String(v)] ?? '—';
const sectionFields = (key: string) => VISIT_SECTIONS.find((s) => s.key === key)!.fields;

async function snapshot(c: any, cycle: number) {
  const v = await latestVisit(c.id, cycle);
  if (!v) throw bad('Submit a field visit before preparing the CRD.', 'CRD বানানোর আগে field visit জমা দিন।');
  const d = v.data;
  const reqs = await find('requirements', { customer_id: c.id, cycle, active: true }, { sort: { id: 1 } });
  const row = (r: any) => ({ code: r.code, title: r.title, priority: labelOf(PRIORITY, r.priority)[0], description: r.description, behavior: r.behavior, acceptance: r.acceptance, feasibility: labelOf(FEASIBILITY, r.feasibility)[0], feature_type: r.feature_type });
  const required = reqs.filter((r) => r.need === 'required');
  const printers = await find('printers', { customer_id: c.id, active: true }, { sort: { id: 1 } });
  const answers = (key: string) => Object.fromEntries(sectionFields(key).filter((f) => d[key]?.[f.key] !== undefined && d[key][f.key] !== '' && d[key][f.key] !== null)
    .map((f) => [f.label[0], f.type === 'tri' ? tri(d[key][f.key]) : String(d[key][f.key])]));
  return {
    d, visit_id: v.id,
    lists: {
      customer: { restaurant: c.restaurant_name, business: c.business_name, owner: c.owner_name, contact: c.contact_person, phone: c.phone, email: c.email, address: [c.address, c.city, c.district, c.state, c.pin].filter(Boolean).join(', ') },
      modules: required.filter((r) => r.kind === 'module').map(row),
      functional: required.filter((r) => r.kind !== 'module').map(row),
      custom_features: required.filter((r) => r.feature_type === 'custom' || r.feasibility === 'custom').map((r) => `${r.code} ${r.title}`),
      future: reqs.filter((r) => r.need === 'future').map((r) => `${r.code} ${r.title}`),
      hardware: answers('tech'),
      printing: answers('printing'),
      printers: printers.map((p) => ({ purpose: p.purpose, brand: p.brand, model: p.model, connection: p.connection, paper: p.paper, location: p.location, compatibility: labelOf(PRINTER_COMPAT, p.compatibility)[0] })),
      android: { answers: answers('android'), status: c.android_requested ? labelOf(ANDROID_STATUS, c.android_status)[0] : 'Not requested', statement: ANDROID_STATEMENT },
      acceptance: required.map((r) => `${r.code}: ${r.acceptance || '(to be written)'}`),
    },
  };
}

async function freshContent(c: any, cycle: number) {
  const { d, visit_id, lists } = await snapshot(c, cycle);
  const p = d.profile ?? {};
  const unsure: string[] = [];
  for (const s of VISIT_SECTIONS) for (const f of s.fields) if (f.type === 'tri' && d[s.key]?.[f.key] === 'not_sure') unsure.push(`Confirm: ${f.label[0]}`);
  if (lists.printers.some((x) => x.compatibility === labelOf(PRINTER_COMPAT, 'pending_validation')[0])) unsure.push('Printer models are pending technical validation.');
  return {
    visit_id, ...lists,
    project_title: `Zen OS for ${c.restaurant_name}`,
    background: lines(p.category && `Category: ${p.category}`, p.outlets && `Outlets: ${p.outlets}`, p.tables && `Tables: ${p.tables}`, p.daily_orders && `Daily orders (approx.): ${p.daily_orders}`, p.peak_hours && `Peak hours: ${p.peak_hours}`,
      `Dine-in: ${tri(p.dine_in)}; Takeaway: ${tri(p.takeaway)}; Online orders: ${tri(p.online_orders)}; Home delivery: ${tri(p.home_delivery)}`),
    workflow: lines(p.order_method && `Orders: ${p.order_method}`, p.billing_method && `Billing: ${p.billing_method}`, p.inventory_process && `Inventory: ${p.inventory_process}`, p.kitchen_comm && `Kitchen: ${p.kitchen_comm}`, p.staff_process && `Staff: ${p.staff_process}`),
    problems: lines(p.difficulties, d.info?.concerns && `Customer concerns: ${d.info.concerns}`, c.problems),
    solution: lists.modules.length ? `Zen OS with: ${lists.modules.map((m) => m.title).join(', ')}.` : '',
    non_functional: '', integrations: '', migration: 'No data migration has been requested.',
    exclusions: lists.future.length ? `Not in this scope (future requirement): ${lists.future.join('; ')}` : '',
    dependencies: 'Customer provides menu, table and staff details, devices and stable internet.',
    assumptions: 'One Zen OS deployment per outlet. Offline operation is not included.',
    risks: '', clarifications: unsure.join('\n'),
  } as Record<string, any>;
}

/** Re-reads requirements, printers and hardware but keeps the text a person has edited. */
export async function refreshRequirementSnapshot(row: any) {
  const c = await one('customers', { id: row.customer_id });
  const { lists, visit_id } = await snapshot(c, row.cycle);
  await update('crds', row.id, { content: json({ ...row.content, ...lists, visit_id }) });
}

async function crdFor(user: User, id: unknown, lock = false) {
  const row = await one('crds', { id: idOf(id) });
  if (!row) throw notFound();
  const customer = await customerFor(user, row.customer_id);
  return { row, customer };
}
const nextVersion = async (customerId: number) => ((await one('crds', { customer_id: customerId }, { sort: { version: -1 } }))?.version ?? 0) + 1;
const openCrd = (customerId: number) => one('crds', { customer_id: customerId, status: { $in: ['draft', 'internal_review', 'feasibility_review', 'customer_review'] } });

crd.post('/customers/:id/crds', need('crd.manage'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  if (await openCrd(c.id)) throw conflict('A CRD is already being prepared for this customer.', 'এই গ্রাহকের একটি CRD আগে থেকেই চলছে।');
  const content = await freshContent(c, c.cycle);
  const row = await insert('crds', { customer_id: c.id, cycle: c.cycle, version: await nextVersion(c.id), content: json(content), created_by: req.user.id, updated_by: req.user.id });
  if (['new', 'contacted', 'interested', 'meeting_scheduled', 'site_visit_completed'].includes(c.status)) await update('customers', c.id, { status: 'requirement_collection' });
  await activity(c.id, 'crd', `CRD v${row.version} drafted`, req.user.id);
  await audit(req, 'crd.create', 'crd', row.id);
  return { id: row.id };
})));

crd.get('/crds/:id', h(async (req) => {
  const { row, customer } = await crdFor(req.user, req.params.id);
  return { ...row, restaurant_name: customer.restaurant_name,
    versions: await find('crds', { customer_id: row.customer_id }, { sort: { version: -1 }, projection: { id: 1, version: 1, status: 1 } }),
    approvals: await attach(await find('approvals', { entity_type: 'crd', entity_id: row.id }, { sort: { id: 1 } }), 'users', 'decided_by', 'name', 'decided_by_name') };
}));

crd.put('/crds/:id', need('crd.manage'), h(async (req) => tx(async () => {
  const { row } = await crdFor(req.user, req.params.id, true);
  if (row.status !== 'draft') throw conflict('Only a draft can be edited. Create a revised version.', 'শুধু খসড়া বদলানো যায়। নতুন version বানান।');
  const content = { ...row.content };
  for (const k of CRD_TEXT_KEYS) if (typeof req.body.content?.[k] === 'string') content[k] = req.body.content[k].slice(0, 8000);
  await update('crds', row.id, { content: json(content), updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'crd.edit', 'crd', row.id);
  return { ok: true };
})));

crd.post('/crds/:id/refresh', need('crd.manage'), h(async (req) => tx(async () => {
  const { row } = await crdFor(req.user, req.params.id, true);
  if (row.status !== 'draft') throw conflict('Only a draft can be refreshed.', 'শুধু খসড়া refresh করা যায়।');
  await refreshRequirementSnapshot(row);
  return { ok: true };
})));

/** Acceptance criteria and behaviour are written by whoever prepares the CRD. */
crd.patch('/requirements/:id/text', need('crd.manage'), h(async (req) => tx(async () => {
  const r = await one('requirements', { id: idOf(req.params.id) });
  if (!r) throw notFound();
  await customerFor(req.user, r.customer_id);
  if (await one('crds', { customer_id: r.customer_id, cycle: r.cycle, status: { $in: ['internal_review', 'feasibility_review', 'customer_review'] } }))
    throw conflict('Requirements cannot change while the CRD is under review.', 'CRD review চলাকালে চাহিদা বদলানো যায় না।');
  const approved = await one('crds', { customer_id: r.customer_id, cycle: r.cycle, status: 'approved' });
  const draft = await one('crds', { customer_id: r.customer_id, cycle: r.cycle, status: 'draft' });
  if (approved && !draft) throw conflict('The scope is approved. Create a revised CRD version first.', 'পরিধি অনুমোদিত। আগে নতুন CRD version বানান।');
  await update('requirements', r.id, { acceptance: req.body.acceptance === undefined ? undefined : optText(req.body.acceptance), behavior: req.body.behavior === undefined ? undefined : optText(req.body.behavior), updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'requirement.text', 'requirement', r.id, { from: r.acceptance, to: req.body.acceptance });
  return { ok: true };
})));

crd.post('/crds/:id/submit', need('crd.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await crdFor(req.user, req.params.id, true);
  if (row.status !== 'draft') throw conflict('This CRD is not a draft.', 'এই CRD খসড়া নয়।');
  await refreshRequirementSnapshot(row);
  const content = (await one('crds', { id: row.id }))!.content;
  const missing: string[] = [];
  for (const k of ['problems', 'solution', 'exclusions']) if (!String(content[k] ?? '').trim()) missing.push(k);
  const reqs = [...content.modules, ...content.functional];
  if (!reqs.length) missing.push('requirements');
  const noAcceptance = reqs.filter((r: any) => !r.acceptance).map((r: any) => r.code);
  if (noAcceptance.length) missing.push(`acceptance criteria: ${noAcceptance.join(', ')}`);
  const names: Record<string, [string, string]> = { problems: ['Business problems', 'ব্যবসায়িক সমস্যা'], solution: ['Proposed solution', 'প্রস্তাবিত সমাধান'], exclusions: ['Exclusions', 'যা অন্তর্ভুক্ত নয়'], requirements: ['Requirements', 'চাহিদা'] };
  const say = (i: 0 | 1) => missing.map((m) => names[m]?.[i] ?? (i ? m.replace('acceptance criteria', 'গ্রহণের শর্ত') : m)).join('; ');
  if (missing.length) throw bad(`Complete before review: ${say(0)}`, `Review-এর আগে পূরণ করুন: ${say(1)}`, { missing });
  await update('crds', row.id, { status: 'internal_review', updated_at: new Date(), updated_by: req.user.id });
  await requestApproval(req, { type: 'crd_review', entity_type: 'crd', entity_id: row.id, customer_id: customer.id, title: `CRD v${row.version} — ${customer.restaurant_name}`, previous_status: 'draft', new_status: 'feasibility_review' });
  await notify(await usersWithRole('tech_lead'), 'crd_review', [`CRD waiting for review: ${customer.restaurant_name}`, `CRD review-এর অপেক্ষায়: ${customer.restaurant_name}`], `/crds/${row.id}`, `crd-${row.id}`);
  return { ok: true };
})));

crd.post('/crds/:id/customer-decision', need('crd.manage', 'acceptance.record'), h(async (req) => tx(async () => {
  const { row, customer } = await crdFor(req.user, req.params.id, true);
  if (row.status !== 'customer_review') throw conflict('This CRD is not waiting for the customer.', 'এই CRD গ্রাহকের অপেক্ষায় নেই।');
  const approved = req.body.approved === true;
  const confirmation = {
    approved, confirmed_by: text(req.body.confirmed_by, 'Name of the person who confirmed', 'যিনি নিশ্চিত করেছেন তাঁর নাম', 200), method: pick(req.body.method, CONFIRM_METHOD, 'method'),
    attachment_id: await attachmentFor(customer.id, req.body.attachment_id, approved), note: optText(req.body.note, 2000), recorded_by: req.user.name, recorded_at: new Date(),
  };
  if (approved) await (await col('crds')).updateMany({ customer_id: customer.id, cycle: row.cycle, status: 'approved' }, { $set: { status: 'superseded' } });
  await update('crds', row.id, { status: approved ? 'approved' : 'rejected', confirmation: json(confirmation), approved_at: approved ? new Date() : null, updated_at: new Date(), updated_by: req.user.id });
  if (approved && customer.status === 'requirement_collection') await update('customers', customer.id, { status: 'proposal_pending' });
  await activity(customer.id, 'crd', `CRD v${row.version} ${approved ? 'approved' : 'rejected'} by customer (${confirmation.confirmed_by})`, req.user.id);
  await audit(req, 'crd.customer_decision', 'crd', row.id, confirmation);
  return { ok: true };
})));

crd.post('/crds/:id/revise', need('crd.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await crdFor(req.user, req.params.id, true);
  if (!['approved', 'rejected', 'customer_review'].includes(row.status)) throw conflict('This version cannot be revised yet.', 'এই version এখনো revise করা যাবে না।');
  if (row.status === 'customer_review') await update('crds', row.id, { status: 'superseded' });
  else if (await openCrd(customer.id)) throw conflict('A CRD is already being prepared for this customer.', 'এই গ্রাহকের একটি CRD আগে থেকেই চলছে।');
  const content = await freshContent(customer, row.cycle);
  for (const k of CRD_TEXT_KEYS) if (row.content[k]) content[k] = row.content[k];
  const v = await insert('crds', { customer_id: customer.id, cycle: row.cycle, version: await nextVersion(customer.id), content: json(content), note: optText(req.body.note, 500) ?? `Revised from v${row.version}`, created_by: req.user.id, updated_by: req.user.id });
  await activity(customer.id, 'crd', `CRD v${v.version} drafted (revision of v${row.version})`, req.user.id);
  await audit(req, 'crd.revise', 'crd', v.id, { from: row.id });
  return { id: v.id };
})));
