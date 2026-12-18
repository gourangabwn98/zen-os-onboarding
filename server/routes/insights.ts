/** Dashboard numbers and reports, all computed from database records. */
import { Router } from 'express';
import { addDays, attach, count as countDocs, countBy, find, istDay, istStart } from '../db';
import { audit, bad, can, forbidden, h, idOf, need, today, visibleIds, type User } from '../lib';
import { ROLES, CR_STATUS, DEFECT_STATUS, LEAD_SOURCE, LEAD_STATUS, PRIORITY, PROJECT_STAGES, QUOTE_STATUS, TICKET_CATEGORY, TICKET_STATUS, isDate, labelOf, round2, type L, type Opt } from '../../shared/core';
import { invoiceView } from './finance';
import { toCsv, toPdf, toXlsx, type Table } from '../export';

export const insights = Router();

export function range(query: any): { from: string; to: string; key: string } {
  const t = today();
  const key = String(query.range ?? 'month');
  if (key === 'today') return { key, from: t, to: t };
  if (key === 'week') return { key, from: addDays(t, -((new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7)), to: t };
  if (key === 'month') return { key, from: t.slice(0, 8) + '01', to: t };
  if (key === 'all') return { key, from: '2000-01-01', to: '2999-12-31' };
  if (key === 'custom' && isDate(String(query.from)) && isDate(String(query.to)) && query.from <= query.to) return { key, from: String(query.from), to: String(query.to) };
  throw bad('Choose a valid date range.', 'সঠিক তারিখের সীমা বেছে নিন।');
}
/** A moment-field filter for an India calendar-day range (inclusive). */
const between = (from: string, to: string) => ({ $gte: istStart(from), $lt: istStart(addDays(to, 1)) });

/** Scope: management sees the company, everyone else sees what they are allowed to see. */
async function scope(u: User, field = 'customer_id'): Promise<Record<string, unknown>> {
  if (can(u, 'dashboard.management')) return {};
  const ids = await visibleIds(u);
  return ids === null ? {} : { [field]: { $in: ids } };
}

insights.get('/dashboard', h(async (req) => {
  const u = req.user;
  const r = range(req.query);
  const onC = await scope(u, 'id');
  const on = await scope(u);
  const inRange = between(r.from, r.to);
  const customers = (f: any) => countDocs('customers', { ...onC, ...f });
  const projects = (f: any) => countDocs('projects', { ...on, ...f });

  // Every number below is independent, so they are fetched in parallel (the same queries as before).
  const all = async <T extends Record<string, Promise<number>>>(o: T) => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, v]) => [k, await v] as const))) as Record<keyof T, number>;
  const activeCycles = (async () => {
    // Customers with a submitted visit in their current opportunity but no approved CRD yet.
    const active = await find('customers', { ...onC, status: { $nin: ['lost', 'on_hold'] } }, { projection: { id: 1, cycle: 1 } });
    const cycleOf = new Map(active.map((c) => [c.id, c.cycle]));
    const visited = new Set((await find('visits', { customer_id: { $in: active.map((c) => c.id) }, status: 'submitted' }, { projection: { customer_id: 1, cycle: 1 } })).filter((v) => cycleOf.get(v.customer_id) === v.cycle).map((v) => v.customer_id));
    const approvedCrd = new Set((await find('crds', { customer_id: { $in: [...visited] }, status: 'approved' }, { projection: { customer_id: 1, cycle: 1 } })).filter((d) => cycleOf.get(d.customer_id) === d.cycle).map((d) => d.customer_id));
    return [...visited].filter((id) => !approvedCrd.has(id)).length;
  })();
  const [period, now, tally, employees, money] = await Promise.all([
    all({
      new_leads: customers({ created_at: inRange }),
      visits: countDocs('visits', { ...on, status: 'submitted', submitted_at: inRange }),
      quotations_sent: countDocs('quotations', { ...on, sent_at: inRange }),
      delivered: projects({ delivered_at: inRange }),
      change_requests: countDocs('change_requests', { ...on, created_at: inRange }),
      tickets_opened: countDocs('tickets', { ...on, created_at: inRange }),
    }) as Promise<Record<string, number>>,
    all({
      total_leads: customers({ is_customer: false }),
      status_new: customers({ status: 'new' }), status_contacted: customers({ status: 'contacted' }), status_interested: customers({ status: 'interested' }),
      meetings: customers({ status: 'meeting_scheduled' }), site_visits: customers({ status: 'site_visit_completed' }),
      pending_crd: activeCycles,
      awaiting_approval: countDocs('approvals', { ...on, decision: 'pending' }),
      active_customers: customers({ is_customer: true }),
      active_projects: projects({ stage: { $nin: ['delivered', 'cancelled'] } }),
      in_development: projects({ stage: { $in: ['development', 'revision'] } }),
      pending_qa: projects({ stage: 'internal_testing' }),
      pending_customer: projects({ stage: { $in: ['customer_demo', 'customer_review'] } }),
      open_tickets: countDocs('tickets', { ...on, status: { $nin: ['resolved', 'closed'] } }),
      open_changes: countDocs('change_requests', { ...on, status: { $nin: ['accepted', 'rejected'] } }),
    }) as Promise<Record<string, number>>,
    countBy('customers', 'status', onC),
    can(u, 'dashboard.management') ? REPORTS.employee_performance.run(u, { ...r }).then((x) => x.rows) : Promise.resolve([]),
    can(u, 'invoice.view') ? (async () => {
      const [invoices, allInv] = await Promise.all([invoiceView(await find('invoices', { ...on, status: 'issued' })), find('invoices', on, { projection: { id: 1 } })]);
      const pays = await find('payments', { invoice_id: { $in: allInv.map((i) => i.id) }, paid_on: { $gte: r.from, $lte: r.to } }, { projection: { amount: 1 } });
      return { received: round2(pays.reduce((a, p) => a + Number(p.amount), 0)), pending: invoices.filter((i) => i.outstanding > 0).length, outstanding: round2(invoices.reduce((a, i) => a + i.outstanding, 0)) };
    })() : Promise.resolve(null),
  ]);
  if (money) { period.payment_received = money.received; now.pending_invoices = money.pending; now.outstanding = money.outstanding; }
  const pipeline = [...tally].map(([status, n]) => ({ status, n }));
  return { range: r, period, now, pipeline, employees, employee_columns: REPORTS.employee_performance.columns };
}));

/* ---------------- reports ---------------- */
interface Filters { from: string; to: string; employee?: number; customer?: number; project?: number }
interface Report { title: L; columns: L[]; perms?: string[]; run(u: User, f: Filters): Promise<{ rows: unknown[][] }> }

const col = (en: string, bn: string): L => [en, bn];
type Cell = (row: any) => unknown;
const lab = (opts: Opt[], key: string): Cell => (r) => ({ label: labelOf(opts, r[key]) });
const v = (key: string): Cell => (r) => r[key];

/**
 * A report over one collection. `customer` is the field holding the customer id (visibility and the customer filter),
 * `date` the field the period applies to ('moment' = Date, 'day' = YYYY-MM-DD string).
 */
function report(title: L, spec: {
  table: string; base?: Record<string, unknown>; columns: [L, Cell][]; customer: string; employee?: string; project?: string;
  date?: string; dateKind?: 'moment' | 'day'; sort?: Record<string, 1 | -1>; perms?: string[];
  rows?: (docs: any[]) => Promise<any[]>;
}): Report {
  return {
    title, columns: spec.columns.map((c) => c[0]), perms: spec.perms,
    async run(u, f) {
      const ids = await visibleIds(u);
      const filter: any = { ...(spec.base ?? {}) };
      if (ids !== null) filter[spec.customer] = { $in: ids };
      if (spec.date) filter[spec.date] = spec.dateKind === 'day' ? { $gte: f.from, $lte: f.to } : between(f.from, f.to);
      if (f.customer) filter[spec.customer] = ids === null || ids.includes(f.customer) ? f.customer : -1;
      for (const [value, field] of [[f.employee, spec.employee], [f.project, spec.project]] as const)
        if (value) { if (!field) throw bad('That filter does not apply to this report.', 'এই report-এ ওই filter নেই।'); filter[field] = value; }
      const docs = await find(spec.table, filter, { sort: spec.sort ?? { id: -1 }, limit: 5000 });
      const rows = spec.rows ? await spec.rows(docs) : docs;
      return { rows: rows.map((r) => spec.columns.map((c) => c[1](r))) };
    },
  };
}
const NAME = col('Restaurant', 'Restaurant'), OWNER = col('Employee', 'কর্মী'), DATE = col('Date', 'তারিখ'), STATUS = col('Status', 'অবস্থা'), COUNT = col('Count', 'সংখ্যা');
const withRestaurant = (rows: any[]) => attach(rows, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name');
const withDay = (field: string) => (rows: any[]) => rows.map((r) => ({ ...r, day: istDay(r[field]) }));
/** Visibility for collections that only know their project: add customer_id from the project first. */
async function viaProject(rows: any[]) {
  const map = new Map((await find('projects', { id: { $in: rows.map((r) => r.project_id) } }, { projection: { id: 1, code: 1, customer_id: 1 } })).map((p) => [p.id, p]));
  return rows.map((r) => ({ ...r, code: map.get(r.project_id)?.code, customer_id: r.customer_id ?? map.get(r.project_id)?.customer_id }));
}

export const REPORTS: Record<string, Report> = {
  lead_conversion: report(col('Lead conversion', 'Lead থেকে গ্রাহক'), {
    table: 'customers', customer: 'id', employee: 'assigned_to', date: 'created_at',
    columns: [[col('Lead source', 'Lead-এর উৎস'), lab(LEAD_SOURCE, 'lead_source')], [col('Leads', 'Lead'), v('leads')], [col('Converted', 'গ্রাহক হয়েছে'), v('converted')], [col('Lost', 'হাতছাড়া'), v('lost')], [col('Conversion %', 'হার %'), v('rate')]],
    rows: async (docs) => {
      const g = new Map<string, { lead_source: string; leads: number; converted: number; lost: number }>();
      for (const c of docs) { const x = g.get(c.lead_source) ?? { lead_source: c.lead_source, leads: 0, converted: 0, lost: 0 }; x.leads++; if (c.is_customer) x.converted++; if (c.status === 'lost') x.lost++; g.set(c.lead_source, x); }
      return [...g.values()].sort((a, b) => b.leads - a.leads).map((x) => ({ ...x, rate: Math.round((1000 * x.converted) / x.leads) / 10 }));
    },
  }),
  employee_performance: {
    title: col('Employee performance', 'কর্মীর কাজ'),
    columns: [OWNER, col('Role', 'Role'), col('Leads created', 'Lead তৈরি'), col('Visits', 'Visit'), col('Follow-ups done', 'Follow-up শেষ'), col('Requirements collected', 'চাহিদা সংগ্রহ'), col('Quotations accepted', 'গৃহীত quotation'), col('Tasks done', 'শেষ task'), col('Feedback recorded', 'মতামত লেখা')],
    async run(u, f) {
      const all = can(u, 'dashboard.management') || can(u, 'employees.view');
      const only = all ? f.employee ?? null : u.id;
      const people = await find('users', { active: true, ...(only ? { id: only } : {}) }, { sort: { name: 1 }, projection: { id: 1, name: 1, role: 1 } });
      const w = between(f.from, f.to);
      const ids = { $in: people.map((p) => p.id) };
      // One grouped count per measure (7 queries in parallel) instead of 7 sequential counts per employee.
      const [leads, visits, followups, reqs, quotes, tasks, feedback] = await Promise.all([
        countBy('customers', 'created_by', { created_by: ids, created_at: w }),
        countBy('visits', 'employee_id', { employee_id: ids, status: 'submitted', submitted_at: w }),
        countBy('followups', 'done_by', { done_by: ids, done_at: w }),
        countBy('requirements', 'created_by', { created_by: ids, created_at: w }),
        countBy('quotations', 'created_by', { created_by: ids, accepted_at: w }),
        countBy('tasks', 'assignee_id', { assignee_id: ids, completed_at: w }),
        countBy('feedback', 'recorded_by', { recorded_by: ids, created_at: w }),
      ]);
      const rows = people.map((p) => [p.name, { label: labelOf(ROLES, p.role) }, ...[leads, visits, followups, reqs, quotes, tasks, feedback].map((m) => m.get(p.id) ?? 0)]);
      return { rows };
    },
  },
  customer_acquisition: report(col('Customer acquisition', 'নতুন গ্রাহক'), {
    table: 'customers', base: { is_customer: true }, customer: 'id', employee: 'assigned_to', date: 'converted_at', sort: { converted_at: -1 },
    columns: [[DATE, v('day')], [NAME, v('restaurant_name')], [col('City', 'শহর'), v('city')], [col('Lead source', 'Lead-এর উৎস'), lab(LEAD_SOURCE, 'lead_source')], [OWNER, v('name')]],
    rows: async (docs) => withDay('converted_at')(await attach(docs, 'users', 'assigned_to', 'name', 'name')),
  }),
  sales_pipeline: report(col('Sales pipeline', 'বিক্রির pipeline'), {
    table: 'customers', customer: 'id', employee: 'assigned_to', date: 'created_at',
    columns: [[STATUS, lab(LEAD_STATUS, 'status')], [COUNT, v('n')]],
    rows: async (docs) => { const g = new Map<string, number>(); for (const c of docs) g.set(c.status, (g.get(c.status) ?? 0) + 1); return [...g].map(([status, n]) => ({ status, n })).sort((a, b) => b.n - a.n); },
  }),
  quotation_conversion: report(col('Quotation conversion', 'Quotation-এর ফল'), {
    table: 'quotations', base: { superseded: false }, customer: 'customer_id', employee: 'created_by', date: 'created_at', perms: ['quotation.view'],
    columns: [[col('Number', 'নম্বর'), v('number')], [col('Version', 'Version'), v('version')], [NAME, v('restaurant_name')], [STATUS, lab(QUOTE_STATUS, 'status')], [col('Total', 'মোট'), v('total')], [DATE, v('day')]],
    rows: async (docs) => withDay('created_at')(await withRestaurant(docs)),
  }),
  project_progress: report(col('Project progress', 'Project-এর অগ্রগতি'), {
    table: 'projects', customer: 'customer_id', project: 'id', date: 'created_at',
    columns: [[col('Project', 'Project'), v('code')], [NAME, v('restaurant_name')], [col('Stage', 'ধাপ'), lab(PROJECT_STAGES, 'stage')], [col('Tasks done', 'শেষ task'), v('done')], [col('All tasks', 'মোট task'), v('total')], [col('Target date', 'লক্ষ্য তারিখ'), v('target_date')]],
    rows: async (docs) => {
      const tasks = await find('tasks', { project_id: { $in: docs.map((d) => d.id) } }, { projection: { project_id: 1, status: 1 } });
      return (await withRestaurant(docs)).map((p) => ({ ...p, done: tasks.filter((t) => t.project_id === p.id && t.status === 'done').length, total: tasks.filter((t) => t.project_id === p.id).length }));
    },
  }),
  delivery: report(col('Delivery', 'Delivery'), {
    table: 'projects', base: { stage: 'delivered' }, customer: 'customer_id', project: 'id', date: 'delivered_at', sort: { delivered_at: -1 },
    columns: [[col('Project', 'Project'), v('code')], [NAME, v('restaurant_name')], [DATE, v('day')], [col('Version', 'Version'), v('ver')], [col('Pending issues', 'বাকি সমস্যা'), v('pending')]],
    rows: async (docs) => (await withRestaurant(docs)).map((p) => ({ ...p, day: p.delivery?.delivery_date ?? null, ver: p.delivery?.version ?? null, pending: p.delivery?.pending_issues ?? null })),
  }),
  change_requests: report(col('Change requests', 'Change request'), {
    table: 'change_requests', customer: 'customer_id', project: 'project_id', employee: 'created_by', date: 'created_at',
    columns: [[col('Number', 'নম্বর'), v('number')], [col('Project', 'Project'), v('code')], [col('Title', 'শিরোনাম'), v('title')], [STATUS, lab(CR_STATUS, 'status')], [col('Extra days', 'বাড়তি দিন'), v('days_impact')], [DATE, v('day')]],
    rows: async (docs) => withDay('created_at')(await viaProject(docs)),
  }),
  defects: {
    title: col('Defects', 'Defect'),
    columns: [col('Project', 'Project'), col('Requirement', 'চাহিদা'), col('Title', 'শিরোনাম'), col('Severity', 'গুরুত্ব'), STATUS, DATE],
    async run(u, f) {
      const ids = await visibleIds(u);
      const projFilter: any = ids === null ? {} : { customer_id: { $in: ids } };
      if (f.customer) projFilter.customer_id = ids === null || ids.includes(f.customer) ? f.customer : -1;
      const projectIds = (await find('projects', projFilter, { projection: { id: 1 } })).map((p) => p.id);
      const filter: any = { project_id: f.project ? (projectIds.includes(f.project) ? f.project : -1) : { $in: projectIds }, created_at: between(f.from, f.to) };
      if (f.employee) filter.created_by = f.employee;
      let rows = await viaProject(await find('defects', filter, { sort: { id: -1 } }));
      rows = await attach(rows, 'requirements', 'requirement_id', 'code', 'req');
      return { rows: rows.map((r) => [r.code, r.req, r.title, { label: labelOf(PRIORITY, r.severity) }, { label: labelOf(DEFECT_STATUS, r.status) }, istDay(r.created_at)]) };
    },
  },
  revenue: {
    title: col('Revenue received', 'প্রাপ্ত আয়'), perms: ['invoice.view'],
    columns: [DATE, col('Invoice', 'Invoice'), NAME, col('Method', 'মাধ্যম'), col('Amount', 'টাকা')],
    async run(u, f) {
      const ids = await visibleIds(u);
      const inv: any = ids === null ? {} : { customer_id: { $in: ids } };
      if (f.customer) inv.customer_id = ids === null || ids.includes(f.customer) ? f.customer : -1;
      if (f.project) inv.project_id = f.project;
      const invoices = await withRestaurant(await find('invoices', inv, { projection: { id: 1, number: 1, customer_id: 1 } }));
      const byId = new Map(invoices.map((i) => [i.id, i]));
      const pf: any = { invoice_id: { $in: invoices.map((i) => i.id) }, paid_on: { $gte: f.from, $lte: f.to } };
      if (f.employee) pf.recorded_by = f.employee;
      const pays = await find('payments', pf, { sort: { paid_on: -1, id: -1 } });
      return { rows: pays.map((p) => [p.paid_on, byId.get(p.invoice_id)?.number, byId.get(p.invoice_id)?.restaurant_name, p.method, p.amount]) };
    },
  },
  outstanding_payments: report(col('Outstanding payments', 'বকেয়া'), {
    table: 'invoices', base: { status: 'issued' }, customer: 'customer_id', project: 'project_id', perms: ['invoice.view'], sort: { due_date: 1 },
    columns: [[col('Invoice', 'Invoice'), v('number')], [NAME, v('restaurant_name')], [col('Due date', 'Due date'), v('due_date')], [col('Total', 'মোট'), v('total')], [col('Paid', 'পরিশোধ'), v('paid')], [col('Outstanding', 'বকেয়া'), v('due')], [STATUS, v('ps')]],
    rows: async (docs) => (await invoiceView(docs)).filter((i) => i.outstanding > 0).map((i) => ({ ...i, due: i.outstanding, ps: i.payment_status })),
  }),
  support_tickets: report(col('Support tickets', 'Support ticket'), {
    table: 'tickets', customer: 'customer_id', project: 'project_id', employee: 'assigned_to', date: 'created_at',
    columns: [[col('Ticket', 'Ticket'), v('id')], [NAME, v('restaurant_name')], [col('Category', 'ধরন'), lab(TICKET_CATEGORY, 'category')], [col('Priority', 'গুরুত্ব'), lab(PRIORITY, 'priority')], [STATUS, lab(TICKET_STATUS, 'status')], [OWNER, v('name')], [col('Same category (this customer)', 'একই ধরনের (এই গ্রাহক)'), v('repeat')], [DATE, v('day')]],
    rows: async (docs) => {
      const all = await find('tickets', { customer_id: { $in: docs.map((t) => t.customer_id) } }, { projection: { customer_id: 1, category: 1 } });
      const rows = withDay('created_at')(await attach(await withRestaurant(docs), 'users', 'assigned_to', 'name', 'name'));
      return rows.map((t) => ({ ...t, repeat: all.filter((z) => z.customer_id === t.customer_id && z.category === t.category).length }));
    },
  }),
  satisfaction: report(col('Customer satisfaction', 'গ্রাহক সন্তুষ্টি'), {
    table: 'feedback', customer: 'customer_id', employee: 'recorded_by', date: 'created_at',
    columns: [[DATE, v('day')], [NAME, v('restaurant_name')], [col('Rating (1-5)', 'Rating (১-৫)'), v('rating')], [col('Comment', 'মন্তব্য'), v('comment')]],
    rows: async (docs) => withDay('created_at')(await withRestaurant(docs)),
  }),
};

const allowed = (u: User, r: Report) => !r.perms || r.perms.every((p) => can(u, p));
insights.get('/reports', need('reports.view'), h(async (req) => Object.entries(REPORTS).filter(([, r]) => allowed(req.user, r)).map(([key, r]) => ({ key, title: r.title }))));
insights.get('/reports/:key', need('reports.view'), h(async (req, res) => {
  const key = String(req.params.key);
  const rep = Object.hasOwn(REPORTS, key) ? REPORTS[key] : undefined;
  if (!rep) throw bad('Unknown report.', 'অজানা report।');
  if (!allowed(req.user, rep)) throw forbidden();
  const r = range(req.query);
  const id = (x: unknown) => (x ? idOf(x) : undefined);
  const { rows } = await rep.run(req.user, { ...r, employee: id(req.query.employee), customer: id(req.query.customer), project: id(req.query.project) });
  const format = String(req.query.format ?? 'json');
  if (format === 'json') return { title: rep.title, columns: rep.columns, rows, range: r };

  const lang = req.query.lang === 'bn' ? 1 : 0;
  const cell = (c: any) => (c && typeof c === 'object' && c.label ? c.label[lang] : c ?? '');
  const table: Table = { title: rep.title[lang], subtitle: r.key === 'all' ? '' : `${r.from} — ${r.to}`, columns: rep.columns.map((c) => c[lang]), rows: rows.map((row) => row.map(cell)) };
  const make = { csv: [toCsv, 'text/csv; charset=utf-8'], xlsx: [toXlsx, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], pdf: [toPdf, 'application/pdf'] } as const;
  if (!Object.hasOwn(make, format)) throw bad('Unknown format.', 'অজানা format।');
  const [fn, mime] = make[format as keyof typeof make];
  const data = await fn(table);
  await audit(req, 'report.export', 'report', null, { report: key, format, rows: rows.length });
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `attachment; filename="${key}-${today()}.${format}"`);
  res.end(data);
}));
