/** Quotations and agreements. */
import { Router } from 'express';
import { attach, find, insert, json, one, tx, update } from '../db';
import { activity, attachmentFor, audit, bad, conflict, customerFor, h, idOf, need, notFound, nextNumber, num, optText, pick, text, today, type User } from '../lib';
import { CONFIRM_METHOD, QUOTE_ITEM_KIND, isDate, totals, type LineItem } from '../../shared/core';
import { requestApproval } from '../approvals';
import { emit } from '../comms';

export const sales = Router();

export function lineItems(input: unknown): LineItem[] {
  if (!Array.isArray(input) || input.length > 100) throw bad('Add at least one line item.', 'অন্তত একটি item যোগ করুন।');
  return input.map((i: any) => ({
    kind: pick(i?.kind ?? 'module', QUOTE_ITEM_KIND, 'item type'), desc: text(i?.desc, 'Item description', 'Item-এর বিবরণ', 300),
    qty: num(i?.qty, 'Quantity', { min: 0.01, max: 1e6 }), unit_price: num(i?.unit_price, 'Price', { min: 0 }),
  }));
}
function quoteBody(b: any) {
  const items = lineItems(b.items);
  const discount = num(b.discount ?? 0, 'Discount');
  const tax_rate = num(b.tax_rate ?? 0, 'Tax rate', { max: 100 });
  const t = totals(items, discount, tax_rate);
  if (discount > t.subtotal) throw bad('Discount cannot exceed the subtotal.', 'Discount মোটের চেয়ে বেশি হতে পারে না।');
  const milestones = (Array.isArray(b.milestones) ? b.milestones.slice(0, 20) : []).map((m: any) => ({ title: text(m?.title, 'Milestone name', 'Milestone-এর নাম', 200), percent: num(m?.percent, 'Milestone percent', { max: 100 }) }));
  if (!isDate(String(b.valid_until ?? ''))) throw bad('Set how long the quotation is valid.', 'Quotation-এর মেয়াদ দিন।');
  if (b.delivery_date && !isDate(String(b.delivery_date))) throw bad('Delivery date is not valid.', 'Delivery-র তারিখ সঠিক নয়।');
  return {
    title: text(b.title, 'Title', 'শিরোনাম', 300), items: json(items), discount, tax_rate, total: t.total, milestones: json(milestones), valid_until: b.valid_until,
    support_terms: optText(b.support_terms), timeline: optText(b.timeline, 500), delivery_date: b.delivery_date || null, exclusions: optText(b.exclusions), exceptions: optText(b.exceptions),
  };
}
async function quoteFor(user: User, id: unknown, lock = false) {
  const row = await one('quotations', { id: idOf(id) });
  if (!row) throw notFound();
  const customer = await customerFor(user, row.customer_id);
  return { row, customer };
}
function must(row: any, ...statuses: string[]) {
  if (row.superseded) throw conflict('A newer version of this quotation exists.', 'এই quotation-এর নতুন version আছে।');
  if (!statuses.includes(row.status)) throw conflict(`Not allowed while the quotation is “${row.status}”.`, `Quotation “${row.status}” অবস্থায় এটি করা যাবে না।`);
}
const touch = (req: any) => ({ updated_at: new Date(), updated_by: req.user.id });
const expired = (row: any) => { if (row.valid_until < today()) throw conflict('This quotation has expired. Create a revised version.', 'এই quotation-এর মেয়াদ শেষ। নতুন version বানান।'); };

sales.get('/quotations/:id', need('quotation.view'), h(async (req) => {
  const { row, customer } = await quoteFor(req.user, req.params.id);
  return { ...row, restaurant_name: customer.restaurant_name, totals: totals(row.items, row.discount, row.tax_rate),
    versions: await find('quotations', { number: row.number }, { sort: { version: -1 }, projection: { id: 1, version: 1, status: 1, total: 1 } }),
    agreement: (await one('agreements', { quotation_id: row.id }, { sort: { id: -1 } })) ?? null,
    approvals: await attach(await find('approvals', { entity_type: 'quotation', entity_id: row.id }, { sort: { id: 1 } }), 'users', 'decided_by', 'name', 'decided_by_name') };
}));

sales.post('/customers/:id/quotations', need('quotation.manage'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id, true);
  const crd = await one('crds', { customer_id: c.id, cycle: c.cycle, status: 'approved' });
  if (!crd) throw bad('A customer-approved CRD is needed before a quotation.', 'Quotation-এর আগে গ্রাহক অনুমোদিত CRD লাগবে।');
  const row = await insert('quotations', { ...quoteBody(req.body), number: await nextNumber('Q'), customer_id: c.id, cycle: c.cycle, crd_id: crd.id, created_by: req.user.id, updated_by: req.user.id });
  await activity(c.id, 'quotation', `Quotation ${row.number} drafted`, req.user.id);
  await audit(req, 'quotation.create', 'quotation', row.id);
  return { id: row.id };
})));

sales.put('/quotations/:id', need('quotation.manage'), h(async (req) => tx(async () => {
  const { row } = await quoteFor(req.user, req.params.id, true);
  must(row, 'draft');
  const body = quoteBody(req.body);
  await update('quotations', row.id, { ...body, ...touch(req) });
  await audit(req, 'quotation.edit', 'quotation', row.id, { from: { total: row.total, discount: row.discount, delivery_date: row.delivery_date }, to: { total: body.total, discount: body.discount, delivery_date: body.delivery_date } });
  return { ok: true };
})));

sales.post('/quotations/:id/submit', need('quotation.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await quoteFor(req.user, req.params.id, true);
  must(row, 'draft');
  expired(row);
  const problems: string[] = [];
  if (!(row.total > 0)) problems.push('total must be more than zero');
  if (Math.round(row.milestones.reduce((a: number, m: any) => a + m.percent, 0) * 100) !== 10000) problems.push('payment milestones must add up to 100%');
  if (!row.support_terms) problems.push('support terms');
  if (!row.timeline) problems.push('timeline');
  if (!row.exclusions) problems.push('exclusions');
  if (problems.length) throw bad(`Complete before approval: ${problems.join('; ')}`, `অনুমোদনের আগে পূরণ করুন: ${problems.join('; ')}`);
  await update('quotations', row.id, { status: 'pending_approval', ...touch(req) });
  const base = { entity_type: 'quotation', entity_id: row.id, customer_id: customer.id, title: `${row.number} v${row.version} — ${customer.restaurant_name}`, previous_status: 'draft', new_status: 'approved' };
  await requestApproval(req, { type: 'quotation', ...base });
  if (row.discount > 0 || row.exceptions) await requestApproval(req, { type: 'discount', ...base });
  return { ok: true };
})));

sales.post('/quotations/:id/send', need('quotation.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await quoteFor(req.user, req.params.id, true);
  must(row, 'approved');
  expired(row);
  await update('quotations', row.id, { status: 'sent', sent_at: new Date(), ...touch(req) });
  if (!['won'].includes(customer.status)) await update('customers', customer.id, { status: 'quotation_sent' });
  await activity(customer.id, 'quotation', `Quotation ${row.number} v${row.version} marked as sent`, req.user.id);
  await emit('quotation_shared', customer.id, { reference: `${row.number} v${row.version}`, amount: '₹' + Number(row.total).toLocaleString('en-IN'), date: row.valid_until }, `quotation_shared:${row.id}`);
  await audit(req, 'quotation.sent', 'quotation', row.id);
  return { ok: true };
})));

sales.post('/quotations/:id/mark', need('quotation.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await quoteFor(req.user, req.params.id, true);
  const to = req.body.status;
  if (to === 'viewed') must(row, 'sent');
  else if (to === 'negotiation') must(row, 'sent', 'viewed');
  else if (to === 'rejected') must(row, 'sent', 'viewed', 'negotiation');
  else throw bad('Unknown status.', 'অজানা status।');
  const note = to === 'rejected' ? text(req.body.note, 'Reason', 'কারণ', 2000) : optText(req.body.note, 2000);
  await update('quotations', row.id, { status: to, acceptance_note: note ?? undefined, ...touch(req) });
  if (to === 'negotiation') await update('customers', customer.id, { status: 'negotiation' });
  await activity(customer.id, 'quotation', `Quotation ${row.number}: ${to}${note ? ` (${note})` : ''}`, req.user.id);
  await audit(req, `quotation.${to}`, 'quotation', row.id, { note });
  return { ok: true };
})));

sales.post('/quotations/:id/revise', need('quotation.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await quoteFor(req.user, req.params.id, true);
  must(row, 'approved', 'sent', 'viewed', 'negotiation', 'rejected', 'expired');
  await update('quotations', row.id, { superseded: true });
  const crd = await one('crds', { customer_id: customer.id, cycle: row.cycle, status: 'approved' });
  const copy = await insert('quotations', {
    number: row.number, version: row.version + 1, customer_id: row.customer_id, cycle: row.cycle, crd_id: crd?.id ?? row.crd_id, title: row.title, items: json(row.items), discount: row.discount, tax_rate: row.tax_rate, total: row.total,
    milestones: json(row.milestones), support_terms: row.support_terms, valid_until: row.valid_until < today() ? today() : row.valid_until, timeline: row.timeline, delivery_date: row.delivery_date, exclusions: row.exclusions, exceptions: row.exceptions,
    created_by: req.user.id, updated_by: req.user.id,
  });
  await activity(customer.id, 'quotation', `Quotation ${row.number} revised to v${copy.version}`, req.user.id);
  await audit(req, 'quotation.revise', 'quotation', copy.id, { from: row.id });
  return { id: copy.id };
})));

sales.post('/quotations/:id/accept', need('quotation.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await quoteFor(req.user, req.params.id, true);
  must(row, 'sent', 'viewed', 'negotiation');
  expired(row);
  const by = text(req.body.confirmed_by, 'Name of the person who accepted', 'যিনি গ্রহণ করেছেন তাঁর নাম', 200);
  const method = pick(req.body.method, CONFIRM_METHOD, 'method');
  await attachmentFor(customer.id, req.body.attachment_id, true);
  await update('quotations', row.id, { status: 'accepted', accepted_at: new Date(), acceptance_note: `${by} · ${method} · file #${req.body.attachment_id}`, ...touch(req) });
  await activity(customer.id, 'quotation', `Quotation ${row.number} accepted by ${by}`, req.user.id);
  await audit(req, 'quotation.accepted', 'quotation', row.id, { by, method, attachment: req.body.attachment_id });
  return { ok: true };
})));

sales.post('/quotations/:id/agreement', need('agreement.manage'), h(async (req) => tx(async () => {
  const { row, customer } = await quoteFor(req.user, req.params.id, true);
  must(row, 'accepted');
  if (await one('agreements', { quotation_id: row.id, status: { $ne: 'rejected' } })) throw conflict('An agreement is already recorded.', 'Agreement আগেই লেখা হয়েছে।');
  const signed_on = String(req.body.signed_on ?? '');
  if (!isDate(signed_on) || signed_on > today()) throw bad('Give the date it was signed.', 'স্বাক্ষরের তারিখ দিন।');
  const a = await insert('agreements', { customer_id: customer.id, cycle: row.cycle, quotation_id: row.id, signatory: text(req.body.signatory, 'Signatory', 'স্বাক্ষরকারী', 200), signed_on, method: pick(req.body.method, CONFIRM_METHOD, 'method'),
    attachment_id: await attachmentFor(customer.id, req.body.attachment_id, true), note: optText(req.body.note, 2000), created_by: req.user.id });
  await requestApproval(req, { type: 'agreement', entity_type: 'agreement', entity_id: a.id, customer_id: customer.id, title: `${row.number} — ${customer.restaurant_name}`, previous_status: 'pending_approval', new_status: 'accepted', attachment_id: a.attachment_id });
  await activity(customer.id, 'agreement', `Signed agreement recorded (${a.signatory}), awaiting approval`, req.user.id);
  await audit(req, 'agreement.record', 'agreement', a.id);
  return { id: a.id };
})));
