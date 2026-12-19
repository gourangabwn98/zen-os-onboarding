/** Invoices and payments. No card numbers, PINs or banking passwords are ever stored. */
import { Router } from 'express';
import { attach, col, find, insert, json, one, tx, update } from '../db';
import { activity, audit, bad, conflict, customerFor, h, idOf, need, notFound, nextNumber, notify, num, optText, pick, text, today, visibleFilter, type User } from '../lib';
import { PAY_METHOD, isDate, round2 } from '../../shared/core';
import { requestApproval } from '../approvals';
import { emit } from '../comms';

export const finance = Router();

/** Paid / outstanding / payment status for invoices, computed from recorded (verified) payments only. */
export async function invoiceView<T extends Record<string, any>>(rows: T[]): Promise<(T & { paid: number; outstanding: number; payment_status: string | null; restaurant_name: string; project_code: string | null })[]> {
  const ids = rows.map((r) => r.id);
  const sums = new Map<number, number>();
  for (const p of await find('payments', { invoice_id: { $in: ids } }, { projection: { invoice_id: 1, amount: 1 } })) sums.set(p.invoice_id, round2((sums.get(p.invoice_id) ?? 0) + Number(p.amount)));
  let out: any[] = rows.map((i) => {
    const paid = sums.get(i.id) ?? 0;
    const payment_status = i.status === 'cancelled' ? 'cancelled' : i.status !== 'issued' ? null : paid >= i.total ? 'paid' : i.due_date < today() ? 'overdue' : paid > 0 ? 'partial' : 'unpaid';
    return { ...i, paid, outstanding: i.status === 'issued' ? Math.max(0, round2(i.total - paid)) : 0, payment_status };
  });
  out = await attach(out, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name');
  out = await attach(out, 'projects', 'project_id', 'code', 'project_code');
  return out;
}

async function body(b: any, customerId: number) {
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100) throw bad('Add at least one line item.', 'অন্তত একটি item যোগ করুন।');
  const items = b.items.map((i: any) => ({ desc: text(i?.desc, 'Item description', 'Item-এর বিবরণ', 300), qty: num(i?.qty, 'Quantity', { min: 0.01, max: 1e6 }), unit_price: num(i?.unit_price, 'Price') }));
  const subtotal = round2(items.reduce((a: number, i: any) => a + i.qty * i.unit_price, 0));
  const discount = num(b.discount ?? 0, 'Discount', { max: subtotal });
  const tax_rate = num(b.tax_rate ?? 0, 'Tax rate', { max: 100 });
  const tax = round2(((subtotal - discount) * tax_rate) / 100);
  const total = round2(subtotal - discount + tax);
  if (!(total > 0)) throw bad('Invoice total must be more than zero.', 'Invoice-এর মোট শূন্যের বেশি হতে হবে।');
  const invoice_date = String(b.invoice_date ?? ''), due_date = String(b.due_date ?? '');
  if (!isDate(invoice_date) || !isDate(due_date) || due_date < invoice_date) throw bad('Check the invoice date and due date.', 'Invoice ও due date ঠিক করুন।');
  let project_id: number | null = null;
  if (b.project_id) {
    const p = await one('projects', { id: idOf(b.project_id), customer_id: customerId });
    if (!p) throw bad('That project belongs to another customer.', 'ওই project অন্য গ্রাহকের।');
    project_id = p.id;
  }
  return { items: json(items), discount, tax_rate, tax, total, invoice_date, due_date, project_id, notes: optText(b.notes, 2000) };
}
async function invoiceFor(user: User, id: unknown, _lock = false) {
  const row = await one('invoices', { id: idOf(id) });
  if (!row) throw notFound();
  await customerFor(user, row.customer_id);
  return row;
}

finance.get('/invoices', need('invoice.view'), h(async (req) => {
  const filter: any = await visibleFilter(req.user);
  if (req.query.customer) filter.customer_id = filter.customer_id ? { $in: (filter.customer_id.$in as number[]).filter((x) => x === idOf(req.query.customer)) } : idOf(req.query.customer);
  let rows = await invoiceView(await find('invoices', filter, { sort: { id: -1 }, limit: 500 }));
  if (req.query.status) rows = rows.filter((r) => r.payment_status === String(req.query.status));
  return rows.slice(0, 200);
}));
finance.get('/invoices/:id', need('invoice.view'), h(async (req) => {
  const row = await invoiceFor(req.user, req.params.id);
  return { ...(await invoiceView([row]))[0],
    payments: await attach(await find('payments', { invoice_id: row.id }, { sort: { id: 1 } }), 'users', 'recorded_by', 'name', 'recorded_by_name'),
    approvals: await attach(await find('approvals', { entity_type: 'invoice', entity_id: row.id }, { sort: { id: 1 } }), 'users', 'decided_by', 'name', 'decided_by_name') };
}));
finance.post('/customers/:id/invoices', need('invoice.manage'), h(async (req) => tx(async () => {
  const c = await customerFor(req.user, req.params.id);
  if (!c.is_customer) throw bad('Invoices are raised only for converted customers.', 'শুধু convert হওয়া গ্রাহকের invoice করা যায়।');
  const row = await insert('invoices', { ...(await body(req.body, c.id)), number: await nextNumber('INV'), customer_id: c.id, created_by: req.user.id, updated_by: req.user.id });
  await audit(req, 'invoice.create', 'invoice', row.id, { total: row.total });
  return { id: row.id };
})));
finance.put('/invoices/:id', need('invoice.manage'), h(async (req) => tx(async () => {
  const row = await invoiceFor(req.user, req.params.id, true);
  if (row.status !== 'draft') throw conflict('Only a draft invoice can be changed.', 'শুধু খসড়া invoice বদলানো যায়।');
  const next = await body(req.body, row.customer_id);
  await update('invoices', row.id, { ...next, updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'invoice.edit', 'invoice', row.id, { from: row.total, to: next.total });
  return { ok: true };
})));
finance.post('/invoices/:id/submit', need('invoice.manage'), h(async (req) => tx(async () => {
  const row = await invoiceFor(req.user, req.params.id, true);
  if (row.status !== 'draft') throw conflict('This invoice is not a draft.', 'এই invoice খসড়া নয়।');
  await update('invoices', row.id, { status: 'pending_approval', updated_at: new Date(), updated_by: req.user.id });
  await requestApproval(req, { type: 'invoice', entity_type: 'invoice', entity_id: row.id, customer_id: row.customer_id, title: `${row.number} (${row.total})`, previous_status: 'draft', new_status: 'issued' });
  return { ok: true };
})));
finance.post('/invoices/:id/cancel', need('invoice.manage'), h(async (req) => tx(async () => {
  const row = await invoiceFor(req.user, req.params.id, true);
  if (row.status === 'cancelled') throw conflict('Already cancelled.', 'আগেই বাতিল।');
  if (await one('payments', { invoice_id: row.id })) throw bad('An invoice with recorded payments cannot be cancelled.', 'Payment লেখা থাকলে invoice বাতিল করা যায় না।');
  const reason = text(req.body.reason, 'Reason', 'কারণ', 500);
  await update('invoices', row.id, { status: 'cancelled', cancel_reason: reason, updated_at: new Date(), updated_by: req.user.id });
  await (await col('approvals')).updateMany({ entity_type: 'invoice', entity_id: row.id, decision: 'pending' }, { $set: { decision: 'rejected', decided_by: req.user.id, decided_at: new Date(), comments: 'Invoice cancelled' } });
  await audit(req, 'invoice.cancel', 'invoice', row.id, { reason });
  return { ok: true };
})));
/**
 * A payment is recorded only by finance staff after they have verified it (bank statement, UPI reference, gateway report).
 * A customer's screenshot is never treated as proof. The same reference cannot be recorded twice on one invoice.
 */
finance.post('/invoices/:id/payments', need('invoice.manage'), h(async (req) => tx(async () => {
  const row = await invoiceFor(req.user, req.params.id, true);
  if (row.status !== 'issued') throw bad('Payments can be recorded only on an issued invoice.', 'শুধু ইস্যু হওয়া invoice-এ payment লেখা যায়।');
  const reference = optText(req.body.reference, 100);
  if (reference && (await one('payments', { invoice_id: row.id, reference }))) throw conflict('A payment with this reference is already recorded.', 'এই reference-এর payment আগেই লেখা আছে।');
  const amount = round2(num(req.body.amount, 'Amount', { min: 0.01 }));
  const paid = (await invoiceView([row]))[0].paid;
  if (amount > round2(row.total - paid)) throw bad(`Amount is more than the outstanding ${round2(row.total - paid)}.`, `টাকার অঙ্ক বাকি ${round2(row.total - paid)}-এর চেয়ে বেশি।`);
  const paid_on = String(req.body.paid_on ?? '');
  if (!isDate(paid_on) || paid_on > today()) throw bad('Give the date the payment was received.', 'Payment পাওয়ার তারিখ দিন।');
  const p = await insert('payments', { invoice_id: row.id, customer_id: row.customer_id, amount, currency: 'INR', method: pick(req.body.method, PAY_METHOD, 'payment method'), reference, paid_on, recorded_by: req.user.id, verification: 'staff_verified' });
  await activity(row.customer_id, 'payment', `Payment recorded on ${row.number}`, req.user.id);
  await emit('payment_verified', row.customer_id, { reference: row.number, amount: '₹' + amount.toLocaleString('en-IN'), detail: reference ?? p.id }, `payment_verified:${p.id}`);
  await audit(req, 'payment.record', 'invoice', row.id, { payment: p.id, amount });
  // The customer's salesperson is told the payment is verified (no amount in the message).
  const c = await one('customers', { id: row.customer_id }, { projection: { assigned_to: 1, restaurant_name: 1 } });
  if (c?.assigned_to && c.assigned_to !== req.user.id) await notify([c.assigned_to], 'payment_verified', [`Payment verified by Finance: ${c.restaurant_name} (${row.number})`, `Finance payment যাচাই করেছে: ${c.restaurant_name} (${row.number})`], `/customers/${row.customer_id}`);
  return { id: p.id };
})));
