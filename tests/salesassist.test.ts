/**
 * Salesman Portal 2.0 API against a REAL MongoDB test database (TEST_MONGODB_DB, name must end in _test).
 * No mocks: every request goes through the Express app, the auth/session layer and the database.
 * Covers onboarding persistence, conversation logging, the next-action engine on real records, follow-ups,
 * ownership/privacy (IDOR), permission-gated money data, reassignment, duplicates, help requests and performance.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeUser, ok, resetDatabase, session, type Session } from './helpers';
import { count, find, insert, one, pool } from '../server/db';
import { today } from '../server/lib';
import { portalVisit } from './fixtures';

let boss: Session, a: Session, b: Session, pre: Session, dev: Session;
let custA: number, custB: number, visitA: number, version = 0;
const lead = (name: string, phone: string, extra: object = {}) => ({ business_name: name, restaurant_name: name, contact_person: 'Fictional Contact', phone, city: 'Testpur', lead_source: 'field', ...extra });
const later = (n: number) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

beforeAll(async () => {
  await resetDatabase();
  await makeUser('super_admin'); await makeUser('sales', 'a'); await makeUser('sales', 'b'); await makeUser('presales'); await makeUser('developer');
  [boss, a, b, pre, dev] = await Promise.all(['super_admin', 'salesa', 'salesb', 'presales', 'developer'].map((r) => session(`${r}@example.test`)));
  custA = ok(await a.post('/customers', lead('Fictional Retail Store', '9100000001', { business_category: 'retail', interested_service: 'billing' }))).body.id;
  custB = ok(await b.post('/customers', lead('Fictional Bistro', '9100000002'))).body.id;
});
afterAll(() => pool.end());

describe('first-time onboarding', () => {
  it('is stored on the server, so it does not repeat on another phone', async () => {
    expect(ok(await a.get('/auth/me')).body.onboarded_at).toBeNull();
    ok(await a.put('/sp/onboarding', { done: true }));
    const otherPhone = await session('salesa@example.test');
    expect(ok(await otherPhone.get('/auth/me')).body.onboarded_at).toEqual(expect.any(String));
    expect(await count('audit_logs', { action: 'onboarding.completed', user_id: a.id })).toBe(1);
    expect((await dev.put('/sp/onboarding', { done: true })).status).toBe(403);
  });
});

describe('next best action on real records', () => {
  it('tells a new salesperson to call a brand-new lead first', async () => {
    const h = ok(await a.get('/sp/home')).body;
    expect(h.next.customer.id).toBe(custA);
    expect(h.next.action.key).toBe('first_contact');
    expect(h.next.action.owner).toBe('me');
    expect(h.counts).toMatchObject({ leads: 1, customers: 0 });
    const t = ok(await a.get('/sp/tasks')).body.tasks;
    expect(t.map((x: any) => x.customer.id)).toEqual([custA]);
    expect(t[0].today).toBe(true);
  });
  it('records a conversation, moves the lead forward and schedules the follow-up', async () => {
    expect((await a.post(`/sp/customers/${custA}/log`, { outcome: 'reached', next_date: '2020-01-01' })).status).toBe(422);
    expect((await a.post(`/sp/customers/${custA}/log`, { outcome: 'call_back' })).status).toBe(422); // needs a date
    expect((await a.post(`/sp/customers/${custA}/log`, { outcome: 'not_interested' })).status).toBe(422); // needs a reason
    ok(await a.post(`/sp/customers/${custA}/log`, { channel: 'call', outcome: 'reached', text: 'Owner busy, spoke to manager' }));
    expect((await one('customers', { id: custA }))!.status).toBe('contacted');
    expect(ok(await a.get('/sp/tasks')).body.tasks[0].action.key).toBe('start_visit');
    ok(await a.post(`/sp/customers/${custA}/log`, { channel: 'meeting', outcome: 'interested', text: 'Wants a demo', next_date: later(3), next_note: 'Confirm visit time' }));
    const c = (await one('customers', { id: custA }))!;
    expect(c).toMatchObject({ status: 'interested', followup_date: later(3) });
    expect(await count('followups', { customer_id: custA, due_date: later(3), done_at: null, assigned_to: a.id })).toBe(1);
    expect(await count('activities', { customer_id: custA, type: 'meeting', summary: { $regex: 'interested' } })).toBe(1);
  });
  it('does not let credentials be recorded in a conversation', async () => {
    expect((await a.post(`/sp/customers/${custA}/log`, { outcome: 'info', text: 'customer OTP is 482910' })).status).toBe(422);
  });
});

describe('ownership and privacy (changing IDs reveals nothing)', () => {
  it('hides other salespeople’s customers from every new endpoint', async () => {
    for (const p of [`/sp/customers/${custA}/workspace`]) expect((await b.get(p)).status, p).toBe(404);
    expect((await b.post(`/sp/customers/${custA}/log`, { outcome: 'info', text: 'x' })).status).toBe(404);
    expect((await b.post(`/sp/customers/${custA}/help`, { message: 'hello there' })).status).toBe(404);
    const fu = (await one('followups', { customer_id: custA, done_at: null }))!;
    expect((await b.post(`/sp/followups/${fu.id}/reschedule`, { due_date: later(5) })).status).toBe(404);
    expect((await b.post(`/sp/followups/${fu.id}/complete`, { outcome: 'x' })).status).toBe(404);
    expect(ok(await b.get('/sp/my-customers')).body.rows.map((r: any) => r.customer.id)).toEqual([custB]);
    expect(ok(await b.get('/sp/tasks')).body.tasks.map((r: any) => r.customer.id)).toEqual([custB]);
    expect(ok(await b.get('/sp/followups')).body.upcoming.every((f: any) => f.customer_id !== custA)).toBe(true);
    expect((await b.get('/sp/customers/999999/workspace')).status).toBe(404);
  });
  it('lets management view but not work a salesperson’s customer', async () => {
    const w = ok(await boss.get(`/sp/customers/${custA}/workspace`)).body;
    expect(w.mine).toBe(false);
    expect((await boss.post(`/sp/customers/${custA}/log`, { outcome: 'info', text: 'note' })).status).toBe(403);
  });
  it('keeps the portal API closed to roles without field work', async () => {
    for (const p of ['/sp/home', '/sp/tasks', '/sp/followups', '/sp/my-customers', '/sp/performance', `/sp/customers/${custA}/workspace`]) expect((await dev.get(p)).status, p).toBe(403);
  });
});

describe('smart follow-ups', () => {
  let late: number;
  it('puts an overdue follow-up at the top of Home', async () => {
    late = (await insert('followups', { customer_id: custA, due_date: '2026-01-02', assigned_to: a.id, note: 'Send brochure', created_by: a.id })).id;
    const f = ok(await a.get('/sp/followups')).body;
    expect(f.overdue.map((x: any) => x.id)).toContain(late);
    const row = f.overdue.find((x: any) => x.id === late);
    expect(row.last.summary).toMatch(/Follow-up on|Meeting/);
    expect(row.action.key).toBe('followup_overdue');
    const h = ok(await a.get('/sp/home')).body;
    expect(h.next.action).toMatchObject({ key: 'followup_overdue', priority: 'urgent', target: { kind: 'followup', id: late } });
    expect(h.counts.overdue).toBe(1);
  });
  it('reschedules only to today or later, and records why', async () => {
    expect((await a.post(`/sp/followups/${late}/reschedule`, { due_date: '2020-01-01' })).status).toBe(422);
    ok(await a.post(`/sp/followups/${late}/reschedule`, { due_date: later(1), reason: 'Customer travelling' }));
    expect((await one('followups', { id: late }))!.due_date).toBe(later(1));
    expect((await one('customers', { id: custA }))!.followup_date).toBe(later(1));
    expect(await count('audit_logs', { action: 'followup.reschedule', entity_id: custA })).toBe(1);
  });
  it('completes with an outcome and books the next one; a second completion is refused', async () => {
    expect((await a.post(`/sp/followups/${late}/complete`, {})).status).toBe(422);
    ok(await a.post(`/sp/followups/${late}/complete`, { outcome: 'Brochure sent on WhatsApp by the owner', next_date: later(7), next_note: 'Ask for feedback' }));
    expect((await one('followups', { id: late }))!.done_by).toBe(a.id);
    expect(await count('followups', { customer_id: custA, due_date: later(7), note: 'Ask for feedback' })).toBe(1);
    expect((await a.post(`/sp/followups/${late}/complete`, { outcome: 'again' })).status).toBe(409);
    expect(ok(await a.get('/sp/followups')).body.completed.map((x: any) => x.id)).toContain(late);
  });
});

describe('ask Admin for help', () => {
  it('notifies reviewers and keeps the request in the customer history', async () => {
    expect((await a.post(`/sp/customers/${custA}/help`, { message: '' })).status).toBe(422);
    const r = ok(await a.post(`/sp/customers/${custA}/help`, { topic: 'pricing', message: 'Customer asks for a discount if signed this week' })).body;
    expect(r.notified).toBeGreaterThan(0);
    expect(ok(await boss.get('/notifications')).body.rows.some((n: any) => n.kind === 'sales_help' && n.link === `/customers/${custA}`)).toBe(true);
    expect(await count('activities', { customer_id: custA, type: 'help_request' })).toBe(1);
  });
});

describe('guided visit with a non-restaurant discovery template', () => {
  const d = portalVisit();
  const retail = { rt_billing: 'manual', rt_barcode: 'no', rt_stock: 'yes', rt_problem: 'Stock runs out without warning' };
  const step = async (key: string, body: object, complete = true) => {
    const r = await a.put(`/sp/visits/${visitA}/steps/${key}`, { ...body, complete, version });
    if (r.status === 200) version = r.body.version;
    return r;
  };
  it('asks the retail questions instead of restaurant service types', async () => {
    visitA = ok(await a.post(`/customers/${custA}/visits`)).body.id;
    version = ok(await a.get(`/sp/visits/${visitA}`)).body.version;
    const { dine_in, takeaway, online_orders, home_delivery, ...profile } = d.profile as any;
    const r = ok(await step('business', { data: { profile } }));
    expect(r.body.status).toBe('needs_attention');
    const fields = r.body.problems.map((p: any) => p.field);
    expect(fields).toEqual(expect.arrayContaining(['rt_billing', 'rt_barcode', 'rt_stock', 'rt_problem']));
    expect(fields).not.toContain('dine_in');
    const done = ok(await step('business', { data: { profile, portal: { discovery: retail } } }));
    expect(done.body.status).toBe('completed');
    const v = ok(await a.get(`/sp/visits/${visitA}`)).body;
    expect(v.data.profile.business_kind).toBe('retail'); // taken from the customer record, not from the phone
    expect(v.data.portal.discovery).toMatchObject(retail);
  });
  it('treats restaurant modules as optional, completes the visit and submits', async () => {
    expect(ok(await step('modules', { data: { modules: {} } })).body.status).toBe('completed');
    const bodies: Record<string, any> = {
      intro: { data: { info: d.info, portal: d.portal }, customer: { owner_name: 'Fictional Owner' } }, problems: { data: { portal: d.portal } }, tech: { data: { tech: d.tech } },
      printers: { data: { printing: d.printing, printers: d.printers } }, android: { data: { android: d.android } }, custom: { data: { custom: d.custom } }, confirm: { data: { info: d.info, portal: d.portal } },
    };
    // While the visit is in progress, the engine says "continue the visit".
    expect(ok(await a.get(`/sp/customers/${custA}/workspace`)).body.action.key).toBe('continue_visit');
    for (const k of Object.keys(bodies)) expect(ok(await step(k, bodies[k])).body.status, k).toBe('completed');
    const s = ok(await a.post(`/sp/visits/${visitA}/submit`, { version })).body;
    expect(s.reference).toMatch(/^VIS-/);
  });
  it('then waits for Admin, explains the block, and moves on after approval', async () => {
    let w = ok(await a.get(`/sp/customers/${custA}/workspace`)).body;
    expect(w.action).toMatchObject({ key: 'await_visit_review', owner: 'admin' });
    expect(w.action.blocked[0]).toContain('Admin has not reviewed');
    expect(w.journey.stages.find((x: any) => x.key === 'visit').state).toBe('done');
    expect(w.journey.stages.find((x: any) => x.key === 'requirements').state).toBe('waiting_admin');
    expect(w.workflow.stages).toHaveLength(16); // the official process is returned unchanged
    ok(await boss.post(`/sales-team/visits/${visitA}/review`, { action: 'approve' }));
    w = ok(await a.get(`/sp/customers/${custA}/workspace`)).body;
    expect(w.action).toMatchObject({ key: 'await_crd', owner: 'team' }); // sales role cannot prepare a CRD
    expect(w.action.blocked[0]).toMatch(/quotation cannot be prepared/i);
    expect(ok(await a.get('/sp/followups')).body.waiting_admin.map((t: any) => t.customer.id)).toContain(custA);
  });
  it('counts the visit in personal performance (real records only)', async () => {
    const p = ok(await a.get('/sp/performance')).body;
    expect(p.metrics.visits_completed.week).toBe(1);
    expect(p.metrics.requirements_submitted.week).toBe(1);
    expect(p.metrics.leads_created.week).toBe(1);
    expect(p.metrics.followups_completed.week).toBe(1);
    expect(p.metrics.customers_contacted.week).toBe(2);
    expect(p.metrics.visits_completed.series).toHaveLength(8);
    expect(ok(await b.get('/sp/performance')).body.metrics.visits_completed.week).toBe(0);
  });
});

describe('customer workspace', () => {
  it('builds the timeline from persisted records only', async () => {
    const w = ok(await a.get(`/sp/customers/${custA}/workspace`)).body;
    const acts = await count('activities', { customer_id: custA });
    const msgs = await count('comm_outbox', { customer_id: custA, channel: { $ne: 'portal' } });
    expect(w.timeline).toHaveLength(acts + msgs);
    for (let i = 1; i < w.timeline.length; i++) expect(new Date(w.timeline[i - 1].at).getTime()).toBeGreaterThanOrEqual(new Date(w.timeline[i].at).getTime());
    expect(w.customer).toMatchObject({ business_category: 'retail', interested_service: 'billing', assigned_name: 'Test salesa' });
    expect(w.visits.map((v: any) => v.id)).toContain(visitA);
    expect(w.requirements.length).toBeGreaterThan(0);
  });
  it('shows money details only to roles allowed to see them', async () => {
    const sales = ok(await a.get(`/sp/customers/${custA}/workspace`)).body;
    expect(Array.isArray(sales.quotations)).toBe(true); // sales has quotation.view
    expect(sales.billing).toEqual({ detail: false, issued: 0, outstanding: false, paid: false }); // no invoice.view: no amounts
    const custP = ok(await pre.post('/customers', lead('Fictional Clinic', '9100000003', { business_category: 'healthcare' }))).body.id;
    // Management can take "View quotations" away from a role; the workspace must follow immediately.
    expect(Array.isArray(ok(await pre.get(`/sp/customers/${custP}/workspace`)).body.quotations)).toBe(true);
    const rp = (await import('../server/db')).col;
    await (await rp('role_permissions')).deleteOne({ role: 'presales', permission: 'quotation.view' });
    const presales = ok(await pre.get(`/sp/customers/${custP}/workspace`)).body;
    await (await rp('role_permissions')).insertOne({ role: 'presales', permission: 'quotation.view' });
    expect(presales.quotations).toBeNull();
    expect(presales.agreements).toBeNull();
    expect(presales.documents.every((x: any) => !['quotation', 'agreement', 'invoice'].includes(x.entity_type))).toBe(true);
    expect(presales.comms).toMatchObject({ email: false, whatsapp: false });
    expect(JSON.stringify(presales.comms)).not.toMatch(/token|secret|password/i);
  });
  it('marks a single notification as read', async () => {
    const n = ok(await a.get('/notifications')).body.rows.find((x: any) => !x.read_at);
    expect(n).toBeTruthy();
    ok(await a.post('/notifications/read', { id: n.id }));
    expect((await one('notifications', { id: n.id }))!.read_at).not.toBeNull();
  });
});

describe('duplicates', () => {
  it('warns first, and tells management when a salesperson adds one anyway', async () => {
    const dup = await a.post('/customers', lead('Fictional Retail Store', '9100000001'));
    expect(dup.status).toBe(409);
    expect(dup.body.details.duplicates.map((x: any) => x.id)).toContain(custA);
    const id = ok(await a.post('/customers', lead('Fictional Retail Store Annex', '9100000001', { confirm_duplicate: true, duplicate_reason: 'Second branch, separate owner' }))).body.id;
    expect(ok(await boss.get('/notifications')).body.rows.some((n: any) => n.kind === 'duplicate_lead' && n.link === `/customers/${id}`)).toBe(true);
    const log = await one('audit_logs', { action: 'customer.create', entity_id: id });
    expect(log!.detail).toMatchObject({ duplicate_override: [custA], reason: 'Second branch, separate owner' });
  });
});

describe('admin reassignment', () => {
  it('moves the workspace, tasks and open follow-ups to the new owner and keeps history', async () => {
    ok(await boss.post(`/customers/${custA}/assign`, { user_id: b.id, as: 'owner', reason: 'Territory change' }));
    expect((await a.get(`/sp/customers/${custA}/workspace`)).status).toBe(404);
    expect(ok(await a.get('/sp/tasks')).body.tasks.map((t: any) => t.customer.id)).not.toContain(custA);
    expect((await a.post(`/sp/customers/${custA}/log`, { outcome: 'info', text: 'x' })).status).toBe(404);
    const w = ok(await b.get(`/sp/customers/${custA}/workspace`)).body;
    expect(w.mine).toBe(true);
    expect(w.assignments[0]).toMatchObject({ from_name: 'Test salesa', to_name: 'Test salesb', reason: 'Territory change' });
    expect(w.visits.map((v: any) => v.id)).toContain(visitA); // history kept
    const open = await find('followups', { customer_id: custA, done_at: null });
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((f) => f.assigned_to === b.id)).toBe(true);
    expect(ok(await b.get('/sp/followups')).body.upcoming.some((f: any) => f.customer_id === custA)).toBe(true);
    expect(ok(await b.get('/sp/tasks')).body.tasks.map((t: any) => t.customer.id)).toContain(custA);
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('performance features keep the same data', () => {
  it('paged task and follow-up lists match the full lists, with complete counts', async () => {
    const full = ok(await b.get('/sp/tasks')).body;
    const today = ok(await b.get('/sp/tasks?cat=today&limit=1')).body;
    expect(today.counts.today).toBe(full.tasks.filter((t: any) => t.today).length);
    expect(today.tasks.length).toBeLessThanOrEqual(1);
    if (today.tasks.length) expect(today.tasks[0]).toEqual(full.tasks.find((t: any) => t.today));
    const all = ok(await b.get('/sp/followups')).body;
    const paged = ok(await b.get('/sp/followups?limit=1')).body;
    for (const k of ['overdue', 'today_list', 'upcoming', 'waiting_customer', 'waiting_admin', 'completed']) {
      expect(paged.counts[k], k).toBe(all[k].length);
      expect(paged[k], k).toEqual(all[k].slice(0, 1));
    }
  });
  it('serves the unread count on its own, equal to the full list’s count', async () => {
    expect(ok(await a.get('/notifications/unread')).body.unread).toBe(ok(await a.get('/notifications')).body.unread);
    expect((await (await import('supertest')).default((await import('./helpers')).app).get('/api/notifications/unread')).status).toBe(401);
  });
  it('compresses API responses for browsers that accept it', async () => {
    const r = await a.get('/sp/tasks').set('accept-encoding', 'gzip');
    expect(r.headers['content-encoding']).toBe('gzip');
    expect(r.status).toBe(200);
  });
});
