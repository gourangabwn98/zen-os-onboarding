/** One fictional customer from first visit to repeat business, through the real HTTP API and database. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeUser, ok, resetDatabase, session, type Session } from './helpers';
import { demoVisit } from './fixtures';
import { col, distinct, pool } from '../server/db';
import { closeBrowser } from '../server/export';
import { runReminders, } from '../server/routes/support';
import { today } from '../server/lib';

const ROLES = ['super_admin', 'admin', 'sales', 'presales', 'pm', 'tech_lead', 'developer', 'qa', 'finance', 'support'];
const s: Record<string, Session> = {};
const id: Record<string, number> = {};
let visitId = 0;
const inDays = (n: number) => new Date(Date.parse(today() + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const detail = async () => ok(await s.super_admin.get(`/customers/${id.customer}`)).body;
const project = async () => ok(await s.super_admin.get(`/projects/${id.project}`)).body;
const pending = async (who: Session, type: string) => ok(await who.get('/approvals')).body.find((a: any) => a.type === type && a.can_decide);
async function decide(who: Session, type: string, decision = 'approved', comments?: string) {
  const a = await pending(who, type);
  if (!a) throw new Error(`no pending ${type} approval`);
  return who.post(`/approvals/${a.id}/decide`, { decision, comments });
}
const file = async (entity: string, entityId?: number) => ok(await s.sales.upload(id.customer, entity, entityId)).body.id as number;
const confirm = (attachment_id?: number) => ({ confirmed_by: 'Fictional Owner', method: 'signed_document', attachment_id });
const quoteBody = (extra: object = {}) => ({
  title: 'Zen OS for Test Kitchen', items: [{ kind: 'module', desc: 'POS billing', qty: 1, unit_price: 1000 }, { kind: 'implementation', desc: 'Setup', qty: 2, unit_price: 250 }, { kind: 'recurring', desc: 'Monthly care', qty: 1, unit_price: 99 }],
  discount: 100, tax_rate: 18, milestones: [{ title: 'Advance', percent: 50 }, { title: 'On delivery', percent: 50 }], valid_until: inDays(30), support_terms: 'Test support terms', timeline: 'Test timeline', delivery_date: inDays(45), exclusions: 'Hardware is not included', ...extra,
});

beforeAll(async () => {
  await resetDatabase();
  for (const r of ROLES) await makeUser(r);
  for (const r of ROLES) s[r] = await session(`${r}@example.test`);
});
afterAll(async () => { await closeBrowser(); await pool.end(); });

describe('1-3 lead and field visit', () => {
  it('creates a lead assigned to the salesperson', async () => {
    id.customer = ok(await s.sales.post('/customers', { business_name: 'Lifecycle Foods (fictional)', restaurant_name: 'Lifecycle Kitchen', phone: '9111100000', city: 'Testpur', lead_source: 'referral', followup_date: today() })).body.id;
  });
  it('saves an unfinished visit as a draft and resumes it', async () => {
    visitId = ok(await s.sales.post(`/customers/${id.customer}/visits`)).body.id;
    ok(await s.sales.put(`/visits/${visitId}`, { data: { info: { purpose: 'Half done' } } }));
    const again = ok(await s.sales.post(`/customers/${id.customer}/visits`)).body;
    expect(again).toEqual({ id: visitId, resumed: true });
    expect(ok(await s.sales.get(`/visits/${visitId}`)).body.data.info.purpose).toBe('Half done');
  });
  it('lists every missing mandatory field before accepting a submission', async () => {
    const r = await s.sales.post(`/visits/${visitId}/submit`, { data: { info: { purpose: 'x' }, printing: { printer_count: 2 }, android: { wants_android_print: 'yes' } } });
    expect(r.status).toBe(422);
    const fields = r.body.details.missing.map((m: any) => `${m.section}.${m.field}`);
    expect(fields).toEqual(expect.arrayContaining(['info.visit_at', 'info.notes', 'profile.category', 'tech.has_android', 'printing.printers', 'android.admin_device']));
    expect((await detail()).requirements).toHaveLength(0);
  });
  it('stores the submitted visit as requirements, printers and statuses', async () => {
    ok(await s.sales.post(`/visits/${visitId}/submit`, { data: demoVisit() }));
    const d = await detail();
    expect(d.customer.status).toBe('requirement_collection');
    expect(d.customer.android_status).toBe('pending_test');
    expect(d.requirements.map((r: any) => r.title).sort()).toEqual(['Customer Loyalty', 'Daily summary by waiter', 'Kitchen Display / KOT', 'POS Billing']);
    expect(d.printers).toHaveLength(1);
    expect(d.printers[0].compatibility).toBe('pending_validation');
    expect((await s.sales.put(`/visits/${visitId}`, { data: {} })).status).toBe(409);
    expect(ok(await s.tech_lead.get('/notifications')).body.rows.some((n: any) => n.kind === 'requirement_submitted')).toBe(true);
  });
  it('lets only the Technical Lead assess, and demands evidence for compatibility', async () => {
    const d = await detail();
    expect((await s.sales.patch(`/requirements/${d.requirements[0].id}`, { feasibility: 'implemented' })).status).toBe(403);
    expect((await s.tech_lead.post(`/customers/${id.customer}/android`, { status: 'compatible' })).status).toBe(422);
    expect((await s.tech_lead.post(`/printers/${d.printers[0].id}/compatibility`, { compatibility: 'compatible', test_note: 'ok' })).status).toBe(422);
  });
});

describe('4-5 requirement document', () => {
  it('drafts a CRD and refuses review while acceptance criteria are missing', async () => {
    id.crd = ok(await s.presales.post(`/customers/${id.customer}/crds`).then(async (r) => {
      if (r.status !== 404) return r; // presales needs to be on the team first
      ok(await s.pm.post(`/customers/${id.customer}/assign`, { user_id: s.presales.id, as: 'team' }));
      return s.presales.post(`/customers/${id.customer}/crds`);
    })).body.id;
    const c = ok(await s.presales.get(`/crds/${id.crd}`)).body.content;
    expect(c.android.statement).toContain('Waiter phones are never printer servers');
    expect(c.modules).toHaveLength(2);
    const d = await detail();
    const kds = d.requirements.find((r: any) => r.module_key === 'kds');
    ok(await s.presales.patch(`/requirements/${kds.id}/text`, { acceptance: '' }));
    const r = await s.presales.post(`/crds/${id.crd}/submit`);
    expect(r.status).toBe(422);
    expect(r.body.message.en).toContain('acceptance criteria');
    ok(await s.presales.patch(`/requirements/${kds.id}/text`, { acceptance: 'A new order appears on the kitchen screen' }));
    ok(await s.presales.post(`/crds/${id.crd}/submit`));
    expect((await s.presales.put(`/crds/${id.crd}`, { content: { solution: 'changed' } })).status).toBe(409);
  });
  it('needs internal approval, then feasibility for every requirement', async () => {
    expect(await pending(s.presales, 'crd_review')).toBeUndefined();
    ok(await s.pm.get('/approvals'));
    ok(await decide(s.pm, 'crd_review'));
    const blocked = await decide(s.tech_lead, 'feasibility');
    expect(blocked.status).toBe(422);
    expect(blocked.body.message.en).toContain('Assess every required requirement');
    for (const r of (await detail()).requirements.filter((x: any) => x.need === 'required'))
      ok(await s.tech_lead.patch(`/requirements/${r.id}`, { feasibility: r.kind === 'custom' ? 'custom' : 'implemented', complexity: 'medium', extra_cost: 'no', approval_status: 'approved' }));
    ok(await decide(s.tech_lead, 'feasibility'));
    expect((await detail()).crds[0].status).toBe('customer_review');
  });
  it('records customer approval only with a signed confirmation, and prints both languages', async () => {
    expect((await s.presales.post(`/crds/${id.crd}/customer-decision`, { approved: true, ...confirm() })).status).toBe(422);
    ok(await s.presales.post(`/crds/${id.crd}/customer-decision`, { approved: true, ...confirm(await file('crd', id.crd)) }));
    for (const lang of ['en', 'bn']) {
      const pdf = await s.presales.get(`/crds/${id.crd}/pdf?lang=${lang}`).buffer(true).parse((res, done) => { const b: Buffer[] = []; res.on('data', (c) => b.push(c)); res.on('end', () => done(null, Buffer.concat(b))); });
      expect(pdf.status).toBe(200);
      expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
      expect(pdf.body.length).toBeGreaterThan(20_000);
    }
  });
});

describe('5-7 quotation and agreement', () => {
  it('computes totals on the server and blocks unapproved quotations', async () => {
    id.quote = ok(await s.sales.post(`/customers/${id.customer}/quotations`, quoteBody({ total: 1 }))).body.id;
    const d = ok(await s.sales.get(`/quotations/${id.quote}`)).body;
    expect(d.totals).toEqual({ subtotal: 1500, discount: 100, taxable: 1400, tax: 252, total: 1652, recurring: 99, optional: 0 });
    expect(d.total).toBe(1652);
    expect((await s.sales.post(`/quotations/${id.quote}/send`)).status).toBe(409);
    expect((await s.developer.get(`/quotations/${id.quote}`)).status).toBe(403);
  });
  it('requires quotation and discount approval from an approver other than the requester', async () => {
    ok(await s.sales.post(`/quotations/${id.quote}/submit`));
    expect(await pending(s.sales, 'quotation')).toBeUndefined();
    const mine = ok(await s.sales.get('/approvals')).body.find((a: any) => a.type === 'quotation');
    expect((await s.sales.post(`/approvals/${mine.id}/decide`, { decision: 'approved' })).status).toBe(403);
    ok(await decide(s.super_admin, 'quotation'));
    expect((await s.sales.post(`/quotations/${id.quote}/send`)).status).toBe(409); // discount still open
    ok(await decide(s.super_admin, 'discount'));
    expect((await s.sales.put(`/quotations/${id.quote}`, quoteBody({ discount: 500 }))).status).toBe(409);
    ok(await s.sales.post(`/quotations/${id.quote}/send`));
  });
  it('keeps versions through negotiation', async () => {
    ok(await s.sales.post(`/quotations/${id.quote}/mark`, { status: 'negotiation', note: 'Wants a lower price' }));
    expect((await detail()).workflow.decisions.d_price).toBe('no');
    const old = id.quote;
    id.quote = ok(await s.sales.post(`/quotations/${old}/revise`)).body.id;
    expect((await s.sales.post(`/quotations/${old}/send`)).status).toBe(409);
    ok(await s.sales.put(`/quotations/${id.quote}`, quoteBody({ discount: 0 })));
    ok(await s.sales.post(`/quotations/${id.quote}/submit`));
    ok(await decide(s.super_admin, 'quotation'));
    ok(await s.sales.post(`/quotations/${id.quote}/send`));
    const d = ok(await s.sales.get(`/quotations/${id.quote}`)).body;
    expect(d.versions.map((v: any) => v.version)).toEqual([2, 1]);
  });
  it('accepts with written confirmation, then an approved agreement converts the lead', async () => {
    expect((await s.sales.post(`/quotations/${id.quote}/accept`, confirm())).status).toBe(422);
    ok(await s.sales.post(`/quotations/${id.quote}/accept`, confirm(await file('quotation', id.quote))));
    id.agreement = ok(await s.sales.post(`/quotations/${id.quote}/agreement`, { signatory: 'Fictional Owner', signed_on: today(), method: 'signed_document', attachment_id: await file('agreement', id.quote) })).body.id;
    expect((await s.sales.post(`/agreements/${id.agreement}/project`)).status).toBe(422);
    expect((await detail()).customer.is_customer).toBe(false);
    ok(await decide(s.super_admin, 'agreement'));
    const d = await detail();
    expect(d.customer.is_customer).toBe(true);
    expect(d.customer.status).toBe('won');
    expect(d.activities.map((a: any) => a.type)).toEqual(expect.arrayContaining(['lead_created', 'visit', 'converted']));
  });
});

describe('8 handover and development', () => {
  it('blocks development until the handover checklist is complete and approved', async () => {
    id.project = ok(await s.sales.post(`/agreements/${id.agreement}/project`)).body.id;
    expect((await s.sales.post(`/agreements/${id.agreement}/project`)).status).toBe(409);
    const early = await s.sales.post(`/projects/${id.project}/handover/submit`);
    expect(early.status).toBe(422);
    expect(early.body.details.missing).toEqual(expect.arrayContaining(['customer_verified', 'pm', 'tl', 'developer']));
    expect((await s.pm.post(`/projects/${id.project}/stage`, { to: 'development' })).status).toBe(409);
    ok(await s.sales.patch(`/projects/${id.project}`, { pm_id: s.pm.id, tl_id: s.tech_lead.id, developer_id: s.developer.id, target_date: inDays(45), checks: { customer_verified: true, scope_confirmed: true, exclusions_confirmed: true, payment_confirmed: true } }));
    ok(await s.sales.post(`/projects/${id.project}/handover/submit`));
    ok(await decide(s.tech_lead, 'handover'));
    expect((await project()).project.stage).toBe('planning');
  });
  it('limits developers to their own tasks and enforces dependencies', async () => {
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'development' }));
    const reqs = (await project()).requirements;
    const a = ok(await s.pm.post(`/projects/${id.project}/tasks`, { title: 'Configure POS', assignee_id: s.developer.id, requirement_id: reqs[0].id, due: today() })).body.id;
    const b = ok(await s.pm.post(`/projects/${id.project}/tasks`, { title: 'Then test run', assignee_id: s.developer.id, depends_on: a })).body.id;
    const c = ok(await s.pm.post(`/projects/${id.project}/tasks`, { title: 'PM only task', assignee_id: s.pm.id })).body.id;
    expect((await s.developer.patch(`/tasks/${c}`, { status: 'done' })).status).toBe(403);
    expect((await s.developer.patch(`/tasks/${b}`, { status: 'done' })).status).toBe(422);
    ok(await s.developer.patch(`/tasks/${a}`, { status: 'done' }));
    ok(await s.developer.patch(`/tasks/${b}`, { status: 'done' }));
    expect((await project()).project.progress).toBe(67);
    expect((await s.developer.post(`/projects/${id.project}/stage`, { to: 'internal_testing' })).status).toBe(403);
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'internal_testing' }));
  });
});

describe('9 internal QA', () => {
  it('blocks the customer demo until every requirement passes and no Critical/High defect is open', async () => {
    expect((await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_demo' })).status).toBe(422);
    const reqs = (await project()).requirements;
    expect((await s.qa.get(`/projects/${id.project}`)).status).toBe(404); // not on the team yet
    expect(ok(await s.pm.get('/notifications')).body.rows.some((n: any) => n.kind === 'qa_unassigned')).toBe(true);
    ok(await s.pm.post(`/customers/${id.customer}/assign`, { user_id: s.qa.id, as: 'team' }));
    const tests: number[] = [];
    for (const r of reqs) tests.push(ok(await s.qa.post(`/projects/${id.project}/tests`, { requirement_id: r.id, scenario: `Check ${r.title}`, expected: r.acceptance, severity: 'high' })).body.id);
    expect((await s.qa.post(`/tests/${tests[0]}/result`, { result: 'fail' })).status).toBe(422);
    ok(await s.qa.post(`/tests/${tests[0]}/result`, { result: 'fail', actual: 'Wrong total shown' }));
    for (const t of tests.slice(1)) ok(await s.qa.post(`/tests/${t}/result`, { result: 'pass' }));
    const blocked = await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_demo' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.message.en).toContain('Critical or High');
    const defect = (await project()).defects[0];
    expect((await s.developer.patch(`/defects/${defect.id}`, { status: 'verified' })).status).toBe(403);
    ok(await s.developer.patch(`/defects/${defect.id}`, { status: 'fixed' }));
    ok(await s.qa.post(`/tests/${tests[0]}/result`, { result: 'pass', actual: 'Correct total' }));
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_demo' }));
  });
});

describe('10-11 demo, acceptance, defect or change', () => {
  it('keeps demo and acceptance separate from QA, and sends a refusal back to revision', async () => {
    expect((await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_review' })).status).toBe(422);
    const demo = () => s.pm.post(`/projects/${id.project}/demos`, { held_on: today(), attendees: 'Owner, PM', feedback: 'Shown the flow' });
    ok(await demo());
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_review' }));
    ok(await s.pm.post(`/projects/${id.project}/acceptance`, { accepted: false, note: 'Total is hard to read', ...confirm() }));
    expect((await project()).project.stage).toBe('revision');
    expect((await detail()).workflow.decisions.d_sat).toBe('no');
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'internal_testing' }));
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_demo' }));
    expect((await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_review' })).status).toBe(422); // the old demo does not count
    ok(await demo());
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_review' }));
    ok(await s.pm.post(`/projects/${id.project}/acceptance`, { accepted: true, ...confirm(await file('project', id.project)) }));
    expect((await project()).project.stage).toBe('approved');
  });
  it('refuses to call something new a defect', async () => {
    const r = await s.pm.post(`/projects/${id.project}/issues`, { kind: 'defect', title: 'Add table booking', description: 'New idea', severity: 'low', requirement_id: 999999 });
    expect(r.status).toBe(422);
    expect(r.body.message.en).toContain('change request');
  });
  it('runs a change request through review, estimate, approval, customer approval, work, QA and acceptance', async () => {
    const cr = ok(await s.pm.post(`/projects/${id.project}/issues`, { kind: 'change', title: 'Table booking', description: 'Guests can book a table' })).body.id;
    const step = (who: Session, b: object = {}) => who.post(`/changes/${cr}/advance`, b);
    expect((await step(s.pm)).status).toBe(422);
    ok(await step(s.pm, { note: 'Outside the approved CRD' }));
    expect((await step(s.pm, { note: 'x' })).status).toBe(403);
    ok(await step(s.tech_lead, { note: 'Feasible' }));
    ok(await step(s.pm, { cost_impact: 500, days_impact: 5 }));
    ok(await step(s.pm));
    expect((await step(s.pm)).status).toBe(409); // waiting for management
    ok(await decide(s.super_admin, 'change_request'));
    expect((await project()).tasks.some((t: any) => t.title.includes('Table booking'))).toBe(false);
    expect((await step(s.pm, confirm())).status).toBe(422);
    const before = (await project()).project;
    ok(await step(s.pm, confirm(await file('project', id.project))));
    const after = (await project()).project;
    expect(after.crd_id).not.toBe(before.crd_id);
    expect(after.target_date).toBe(inDays(50));
    ok(await step(s.pm, { developer_id: s.developer.id }));
    expect((await project()).project.stage).toBe('revision');
    expect((await step(s.qa)).status).toBe(422);
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'internal_testing' }));
    const req = (await project()).requirements.find((r: any) => r.kind === 'change');
    const t = ok(await s.qa.post(`/projects/${id.project}/tests`, { requirement_id: req.id, scenario: 'Book a table', expected: 'Booking is listed', severity: 'medium' })).body.id;
    ok(await s.qa.post(`/tests/${t}/result`, { result: 'pass' }));
    ok(await step(s.qa));
    ok(await step(s.pm, confirm(await file('project', id.project))));
    expect((await detail()).crds.map((c: any) => [c.version, c.status])).toEqual([[2, 'approved'], [1, 'superseded']]);
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_demo' }));
    ok(await s.pm.post(`/projects/${id.project}/demos`, { held_on: today(), attendees: 'Owner', feedback: 'Booking shown' }));
    ok(await s.pm.post(`/projects/${id.project}/stage`, { to: 'customer_review' }));
    ok(await s.pm.post(`/projects/${id.project}/acceptance`, { accepted: true, ...confirm(await file('project', id.project)) }));
  });
});

describe('12 release, delivery and training', () => {
  it('needs release approval, a full checklist and recorded acceptance', async () => {
    expect((await s.pm.post(`/projects/${id.project}/delivery/submit`)).status).toBe(409);
    ok(await s.pm.post(`/projects/${id.project}/release`));
    ok(await decide(s.tech_lead, 'release'));
    expect((await project()).project.stage).toBe('ready_for_deployment');
    const all = { production_config: true, customer_account: true, staff_accounts: true, training_customer: true, training_admin: true, training_waiter: true, training_kitchen: true, printer_setup: true, documentation: true, support_shared: true, delivery_date: today(), version: '1.0.0-test' };
    ok(await s.support.patch(`/projects/${id.project}/delivery`, all));
    ok(await s.pm.post(`/projects/${id.project}/delivery/acceptance`, { accepted: true, ...confirm(await file('project', id.project)) }));
    const blocked = await s.pm.post(`/projects/${id.project}/delivery/submit`);
    expect(blocked.status).toBe(422);
    expect(blocked.body.details.missing).toEqual(['android_verified']); // Android printing was requested and never tested
    ok(await s.tech_lead.post(`/customers/${id.customer}/android`, { status: 'alternative_required', note: 'Test fixture: phone could not reach printer; agreed counter fallback.' }));
    ok(await s.pm.post(`/projects/${id.project}/delivery/submit`));
    ok(await decide(s.super_admin, 'delivery_acceptance'));
    expect((await project()).project.stage).toBe('delivered');
  });
});

describe('13 invoice and payment', () => {
  const invoice = () => ({ project_id: id.project, items: [{ desc: 'Balance', qty: 3, unit_price: 333.33 }], discount: 0, tax_rate: 18, invoice_date: today(), due_date: inDays(2) });
  it('lets only Finance create it and a manager approve it', async () => {
    expect((await s.sales.post(`/customers/${id.customer}/invoices`, invoice())).status).toBe(403);
    expect((await s.admin.post(`/customers/${id.customer}/invoices`, invoice())).status).toBe(403);
    id.invoice = ok(await s.finance.post(`/customers/${id.customer}/invoices`, invoice())).body.id;
    const d = ok(await s.finance.get(`/invoices/${id.invoice}`)).body;
    expect([d.tax, d.total, d.payment_status]).toEqual([180, 1179.99, null]);
    expect((await s.finance.post(`/invoices/${id.invoice}/payments`, { amount: 1, method: 'cash', paid_on: today() })).status).toBe(422);
    ok(await s.finance.post(`/invoices/${id.invoice}/submit`));
    ok(await decide(s.super_admin, 'invoice'));
    expect((await s.finance.put(`/invoices/${id.invoice}`, invoice())).status).toBe(409);
  });
  it('tracks partial and full payment and refuses overpayment or cancellation', async () => {
    let n = 0;
    const pay = (amount: number, reference = `TEST-REF-${++n}`) => s.finance.post(`/invoices/${id.invoice}/payments`, { amount, method: 'upi', reference, paid_on: today() });
    ok(await pay(179.99, 'TEST-REF-A'));
    expect((await pay(10, 'TEST-REF-A')).status).toBe(409); // the same transaction reference cannot be recorded twice
    expect(ok(await s.finance.get(`/invoices/${id.invoice}`)).body.payment_status).toBe('partial');
    await runReminders();
    await runReminders();
    expect(ok(await s.finance.get('/notifications')).body.rows.filter((n: any) => n.kind === 'invoice_due')).toHaveLength(1);
    expect((await pay(1000.01)).status).toBe(422);
    ok(await pay(1000));
    const d = ok(await s.finance.get(`/invoices/${id.invoice}`)).body;
    expect([d.payment_status, d.outstanding]).toEqual(['paid', 0]);
    expect((await s.finance.post(`/invoices/${id.invoice}/cancel`, { reason: 'x' })).status).toBe(422);
  });
});

describe('14-16 support, feedback and repeat business', () => {
  it('moves a ticket only along allowed steps and needs a resolution', async () => {
    const t = ok(await s.support.post(`/customers/${id.customer}/tickets`, { title: 'Printer stopped', description: 'No KOT', category: 'printing', priority: 'high' })).body.id;
    expect((await s.support.patch(`/tickets/${t}`, { status: 'closed' })).status).toBe(409);
    ok(await s.support.patch(`/tickets/${t}`, { assigned_to: s.developer.id }));
    ok(await s.support.patch(`/tickets/${t}`, { status: 'in_progress' }));
    expect((await s.support.patch(`/tickets/${t}`, { status: 'resolved' })).status).toBe(422);
    ok(await s.support.patch(`/tickets/${t}`, { status: 'escalated' }));
    ok(await s.support.patch(`/tickets/${t}`, { status: 'resolved', resolution: 'Cable replaced', rating: 4 }));
    ok(await s.support.patch(`/tickets/${t}`, { status: 'closed' }));
    expect((await s.support.patch(`/tickets/${t}`, { priority: 'low' })).status).toBe(409);
    expect(ok(await s.developer.get(`/tickets/${t}`)).body.history.length).toBeGreaterThan(3);
  });
  it('opens a new opportunity from feedback without losing history', async () => {
    const before = (await detail()).activities.length;
    ok(await s.support.post(`/customers/${id.customer}/feedback`, { rating: 5, comment: 'Wants online ordering next', new_requirement: true }));
    const d = await detail();
    expect(d.customer.cycle).toBe(2);
    expect(d.customer.status).toBe('requirement_collection');
    expect(d.workflow.decisions.d_new).toBe('yes');
    expect(d.workflow.stages[15].done).toBe(true);
    expect(d.activities.length).toBeGreaterThan(before);
    expect(d.requirements.filter((r: any) => r.cycle === 1).length).toBeGreaterThan(0);
  });
});

describe('dashboard, reports and exports', () => {
  it('counts from the database', async () => {
    const d = ok(await s.super_admin.get('/dashboard?range=today')).body;
    expect(d.period).toMatchObject({ new_leads: 1, visits: 1, delivered: 1, change_requests: 1, tickets_opened: 1, payment_received: 1179.99 });
    expect(d.now).toMatchObject({ active_customers: 1, total_leads: 0, outstanding: 0, open_tickets: 0, awaiting_approval: 0 });
    expect(d.employees.length).toBe(ROLES.length);
    const dev = ok(await s.developer.get('/dashboard')).body;
    expect(dev.now.outstanding).toBeUndefined();
    expect(dev.employees).toEqual([]);
    expect((await s.super_admin.get('/dashboard?range=custom&from=2026-13-01&to=2026-01-01')).status).toBe(422);
  });
  it('runs every report and exports CSV, Excel and PDF', async () => {
    const list = ok(await s.super_admin.get('/reports')).body;
    expect(list).toHaveLength(13);
    for (const r of list) ok(await s.super_admin.get(`/reports/${r.key}?range=all`));
    for (const r of list) ok(await s.super_admin.get(`/reports/${r.key}?range=all&customer=${id.customer}`).then((x) => (x.status === 422 ? s.super_admin.get(`/reports/${r.key}?range=all`) : x)));
    for (const format of ['csv', 'xlsx', 'pdf']) {
      const r = await s.super_admin.get(`/reports/revenue?range=all&format=${format}&lang=bn`);
      expect(r.status).toBe(200);
      expect(r.headers['content-disposition']).toContain(`.${format}`);
    }
  });
  it('applies permissions to reports and exports', async () => {
    expect((await s.developer.get('/reports')).status).toBe(403);
    expect((await s.tech_lead.get('/reports/revenue?format=csv')).status).toBe(403);
    expect((await s.support.get('/reports/quotation_conversion')).status).toBe(403);
    const mine = ok(await s.sales.get('/reports/employee_performance?range=all')).body;
    expect(mine.rows).toHaveLength(1);
  });
  it('neutralises spreadsheet formulas in exported text', async () => {
    await (await col('feedback')).updateMany({}, { $set: { comment: '=HYPERLINK("http://example.test")' } });
    const r = await s.super_admin.get('/reports/satisfaction?range=all&format=csv');
    expect(r.text).toContain("'=HYPERLINK");
  });
  it('left an audit trail of the important changes', async () => {
    const actions = await distinct('audit_logs', 'action');
    expect(actions).toEqual(expect.arrayContaining(['customer.create', 'visit.submit', 'approval.approved', 'quotation.accepted', 'project.stage', 'test.result', 'change.advance', 'payment.record', 'report.export', 'file.upload']));
  });
});
