/** Printable CRD, quotation and invoice. Anything not approved is clearly watermarked. */
import { Router, type Response } from 'express';
import { find, one } from '../db';
import { audit, customerFor, h, idOf, need, notFound } from '../lib';
import { esc, htmlTable, renderPdf } from '../export';
import { CONFIRM_METHOD, CRD_STATUS, INVOICE_STATUS, PRINTER_FIELDS, QUOTE_ITEM_KIND, QUOTE_STATUS, labelOf, totals, type L } from '../../shared/core';

export const documents = Router();
const money = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function send(res: Response, name: string, pdf: Buffer) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\w.-]/g, '-')}.pdf"`);
  res.end(pdf);
}
const tools = (lang: unknown) => {
  const i = lang === 'bn' ? 1 : 0;
  const t = (en: string, bn: string) => (i ? bn : en);
  const section = (title: string, html: string) => (html ? `<h2>${esc(title)}</h2>${html}` : '');
  const para = (v: unknown) => (String(v ?? '').trim() ? `<p>${esc(v)}</p>` : '');
  const list = (a: unknown[]) => (a?.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  const pairs = (o: Record<string, unknown>) => (Object.keys(o ?? {}).length ? htmlTable([t('Item', 'বিষয়'), t('Answer', 'উত্তর')], Object.entries(o)) : '');
  return { i: i as 0 | 1, t, section, para, list, pairs };
};

const CUSTOMER_LABELS: Record<string, L> = { restaurant: ['Restaurant', 'Restaurant'], business: ['Business', 'ব্যবসা'], owner: ['Owner', 'মালিক'], contact: ['Contact person', 'যোগাযোগের ব্যক্তি'], phone: ['Phone', 'Phone'], email: ['Email', 'Email'], address: ['Address', 'ঠিকানা'] };
const printerLabel = (key: string, value: string, i: 0 | 1) => labelOf(PRINTER_FIELDS.find((f) => f.key === key)!.options!, value)[i];

documents.get('/crds/:id/pdf', h(async (req, res) => {
  const row = await one('crds', { id: idOf(req.params.id) });
  if (!row) throw notFound();
  const cust = await customerFor(req.user, row.customer_id);
  const { i, t, section, para, list, pairs } = tools(req.query.lang);
  const c = row.content;
  const reqTable = (items: any[]) => (items?.length ? htmlTable(['Code', t('Requirement', 'চাহিদা'), t('Priority', 'গুরুত্ব'), t('Expected behaviour', 'কীভাবে কাজ করবে'), 'Feasibility'], items.map((r) => [r.code, [r.title, r.description].filter(Boolean).join(' — '), r.priority, r.behavior, r.feasibility])) : '');
  const conf = row.confirmation;
  const body = `<h1>${esc(t('Customer Requirement Document (CRD)', 'গ্রাহকের চাহিদার নথি (CRD)'))}</h1>
    <p><b>${esc(c.project_title)}</b></p><p class="muted">${esc(`Version ${row.version} · ${labelOf(CRD_STATUS, row.status)[i]}`)}</p>`
    + section(t('Customer details', 'গ্রাহকের বিবরণ'), pairs(Object.fromEntries(Object.entries(c.customer).filter(([, v]) => v).map(([k, v]) => [CUSTOMER_LABELS[k]?.[i] ?? k, v]))))
    + section(t('Business background', 'ব্যবসার পটভূমি'), para(c.background))
    + section(t('Current workflow', 'এখনকার কাজের ধারা'), para(c.workflow))
    + section(t('Business problems', 'ব্যবসায়িক সমস্যা'), para(c.problems))
    + section(t('Proposed solution', 'প্রস্তাবিত সমাধান'), para(c.solution))
    + section(t('Required modules', 'দরকারি module'), reqTable(c.modules))
    + section(t('Functional requirements', 'কাজের চাহিদা'), reqTable(c.functional))
    + section(t('Non-functional requirements', 'Non-functional চাহিদা'), para(c.non_functional))
    + section(t('Custom features', 'Custom feature'), list(c.custom_features))
    + section(t('Hardware', 'Hardware'), pairs(c.hardware))
    + section(t('Printers', 'Printer'), (c.printers?.length ? htmlTable([t('Purpose', 'কাজ'), 'Brand', 'Model', t('Connection', 'সংযোগ'), t('Paper', 'কাগজ'), t('Compatibility', 'Compatibility')], c.printers.map((p: any) => [printerLabel('purpose', p.purpose, i), p.brand, p.model, printerLabel('connection', p.connection, i), printerLabel('paper', p.paper, i), p.compatibility])) : '') + pairs(c.printing))
    + section(t('Android printing workflow', 'Android থেকে printing'), `<p><b>${esc(t('Status', 'অবস্থা'))}:</b> ${esc(c.android.status)}</p>${pairs(c.android.answers)}<p>${esc(c.android.statement)}</p>`)
    + section(t('Integrations', 'Integration'), para(c.integrations))
    + section(t('Data migration', 'Data migration'), para(c.migration))
    + section(t('Exclusions', 'যা অন্তর্ভুক্ত নয়'), para(c.exclusions))
    + section(t('Dependencies', 'নির্ভরশীলতা'), para(c.dependencies))
    + section(t('Assumptions', 'ধরে নেওয়া বিষয়'), para(c.assumptions))
    + section(t('Acceptance criteria', 'গ্রহণের শর্ত'), list(c.acceptance))
    + section(t('Risks', 'ঝুঁকি'), para(c.risks))
    + section(t('Pending clarifications', 'যা এখনো পরিষ্কার নয়'), para(c.clarifications))
    + section(t('Customer approval', 'গ্রাহকের অনুমোদন'), conf?.approved ? para(conf.change_request ? `${conf.change_request}: ${conf.proof}` : `${conf.confirmed_by} · ${labelOf(CONFIRM_METHOD, conf.method)[i]} · ${new Date(conf.recorded_at).toLocaleDateString('en-GB')} (${t('recorded by', 'লিখেছেন')} ${conf.recorded_by})`) : para(t('Not yet approved by the customer.', 'গ্রাহক এখনো অনুমোদন করেননি।')));
  await audit(req, 'document.export', 'crd', row.id);
  send(res, `CRD-${cust.id}-v${row.version}`, await renderPdf('CRD', body, { watermark: row.status === 'approved' ? undefined : row.status === 'superseded' ? 'REPLACED' : 'DRAFT — NOT APPROVED' }));
}));

function itemTable(i: 0 | 1, items: any[]) {
  const t = (en: string, bn: string) => (i ? bn : en);
  return htmlTable([t('Type', 'ধরন'), t('Description', 'বিবরণ'), t('Qty', 'পরিমাণ'), t('Rate', 'দর'), t('Amount', 'টাকা')],
    items.map((x) => [x.kind ? labelOf(QUOTE_ITEM_KIND, x.kind)[i] : '', x.desc, x.qty, money(x.unit_price), money(x.qty * x.unit_price)]), [2, 3, 4]);
}
const sumTable = (rows: [string, string][]) => `<table style="width:46%;margin-left:auto">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td class="n">${esc(v)}</td></tr>`).join('')}</table>`;

documents.get('/quotations/:id/pdf', need('quotation.view'), h(async (req, res) => {
  const row = await one('quotations', { id: idOf(req.params.id) });
  if (!row) throw notFound();
  const cust = await customerFor(req.user, row.customer_id);
  await audit(req, 'document.export', 'quotation', row.id);
  send(res, `${row.number}-v${row.version}`, await quotationPdf(row, cust, req.query.lang));
}));
/** Official quotation PDF (also offered to the customer in the Customer Portal). */
export async function quotationPdf(row: any, cust: any, lang: unknown) {
  const { i, t, section, para } = tools(lang);
  const s = totals(row.items, row.discount, row.tax_rate);
  const approved = !['draft', 'pending_approval'].includes(row.status) && !row.superseded && !['rejected', 'expired'].includes(row.status);
  const body = `<h1>${esc(t('Quotation', 'Quotation'))} ${esc(row.number)} · v${row.version}</h1>
    <p><b>${esc(row.title)}</b></p><p>${esc([cust.restaurant_name, cust.owner_name, cust.address, cust.city].filter(Boolean).join(', '))}</p>
    <p class="muted">${esc(`${labelOf(QUOTE_STATUS, row.status)[i]} · ${t('Valid until', 'মেয়াদ')} ${row.valid_until}`)}</p>`
    + itemTable(i, row.items)
    + sumTable([[t('Subtotal', 'যোগফল'), money(s.subtotal)], [t('Discount', 'ছাড়'), money(s.discount)], [`${t('Tax', 'কর')} ${row.tax_rate}%`, money(s.tax)], [t('Total', 'মোট'), money(s.total)],
      ...(s.recurring ? [[t('Recurring charges (separate)', 'নিয়মিত charge (আলাদা)'), money(s.recurring)] as [string, string]] : []), ...(s.optional ? [[t('Optional services (not included)', 'ঐচ্ছিক (মোটে নেই)'), money(s.optional)] as [string, string]] : [])])
    + section(t('Payment milestones', 'Payment-এর ধাপ'), row.milestones.length ? htmlTable([t('Milestone', 'ধাপ'), '%', t('Amount', 'টাকা')], row.milestones.map((m: any) => [m.title, m.percent, money((s.total * m.percent) / 100)]), [1, 2]) : '')
    + section(t('Timeline', 'সময়সীমা'), para([row.timeline, row.delivery_date && `${t('Target delivery', 'Delivery-র লক্ষ্য')}: ${row.delivery_date}`].filter(Boolean).join('\n')))
    + section(t('Support terms', 'Support-এর শর্ত'), para(row.support_terms))
    + section(t('Exclusions', 'যা অন্তর্ভুক্ত নয়'), para(row.exclusions))
    + section(t('Commercial exceptions', 'বিশেষ শর্ত'), para(row.exceptions));
  return renderPdf(row.number, body, { watermark: approved ? undefined : row.superseded ? 'REPLACED' : row.status === 'rejected' ? 'REJECTED' : row.status === 'expired' ? 'EXPIRED' : 'DRAFT — NOT APPROVED' });
}

documents.get('/invoices/:id/pdf', need('invoice.view'), h(async (req, res) => {
  const row = await one('invoices', { id: idOf(req.params.id) });
  if (!row) throw notFound();
  const cust = await customerFor(req.user, row.customer_id);
  await audit(req, 'document.export', 'invoice', row.id);
  send(res, row.number, await invoicePdf(row, cust, req.query.lang));
}));
/** Official invoice PDF with its verified payment history (also offered in the Customer Portal). */
export async function invoicePdf(row: any, cust: any, lang: unknown) {
  const { i, t, section, para } = tools(lang);
  const payments = await find('payments', { invoice_id: row.id }, { sort: { id: 1 } });
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  const subtotal = row.items.reduce((a: number, x: any) => a + x.qty * x.unit_price, 0);
  const project = row.project_id ? await one('projects', { id: row.project_id }) : null;
  const body = `<h1>${esc(t('Invoice', 'Invoice'))} ${esc(row.number)}</h1><p>${esc([cust.restaurant_name, cust.business_name, cust.address, cust.city].filter(Boolean).join(', '))}</p>
    <p class="muted">${esc(`${t('Date', 'তারিখ')} ${row.invoice_date} · Due ${row.due_date}${project ? ` · ${project.code}` : ''} · ${labelOf(INVOICE_STATUS, row.status)[i]}`)}</p>`
    + itemTable(i, row.items)
    + sumTable([[t('Subtotal', 'যোগফল'), money(subtotal)], [t('Discount', 'ছাড়'), money(row.discount)], [`${t('Tax', 'কর')} ${row.tax_rate}%`, money(row.tax)], [t('Total', 'মোট'), money(row.total)], [t('Paid', 'পরিশোধ'), money(paid)], [t('Outstanding', 'বাকি'), money(row.status === 'cancelled' ? 0 : row.total - paid)]])
    + section(t('Payment history', 'Payment-এর ইতিহাস'), payments.length ? htmlTable([t('Date', 'তারিখ'), t('Method', 'মাধ্যম'), 'Reference', t('Amount', 'টাকা')], payments.map((p) => [p.paid_on, p.method, p.reference, money(p.amount)]), [3]) : '')
    + section(t('Notes', 'নোট'), para(row.notes));
  return renderPdf(row.number, body, { watermark: row.status === 'issued' ? undefined : row.status === 'cancelled' ? 'CANCELLED' : 'DRAFT — NOT APPROVED' });
}
export function sendPdf(res: Response, name: string, pdf: Buffer) { send(res, name, pdf); }
export type { L };
