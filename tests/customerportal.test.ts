/**
 * Customer Portal, communication engine and generated documents against a real MongoDB test database.
 * Records belonging to "customer B" are created directly in the database so the tests can prove that
 * customer A cannot reach them through any customer endpoint by changing an id.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app, makeUser, ok, resetDatabase, session, type Session } from './helpers';
import { col, count, find, insert, one, pool } from '../server/db';
import { emit, processOutbox } from '../server/comms';
import { storage } from '../server/storage';
import { closeBrowser } from '../server/export';

let boss: Session, sales: Session;
let custA: number, custB: number;
const ids: Record<string, number> = {};
const lead = (name: string, phone: string, email: string) => ({ business_name: `${name} Pvt (fictional)`, restaurant_name: name, phone, email, city: 'Testpur', lead_source: 'field' });

/** A browser-like customer session (its own cookie jar). */
function customer() {
  const agent = request.agent(app);
  const send = (m: 'get' | 'post' | 'put', path: string, body?: object) => { const r = agent[m]('/api' + path).set('x-requested-with', 'ezentix'); return body === undefined ? r : r.send(body); };
  return { agent, get: (p: string) => send('get', p), post: (p: string, b: object = {}) => send('post', p, b), put: (p: string, b: object) => send('put', p, b),
    upload: (p: string, fields: Record<string, string>, content = Buffer.from('%PDF-1.4 fictional'), name = 'doc.pdf') => { let r = agent.post('/api' + p).set('x-requested-with', 'ezentix'); for (const [k, v] of Object.entries(fields)) r = r.field(k, v); return r.attach('file', content, name); } };
}
type C = ReturnType<typeof customer>;
let a: C, b: C;
const tokenOf = (link: string) => new URL(link).searchParams.get('token')!;
const PW = 'Customer-pass-2026';
const FULL = {
  business: { business_name: 'Kitchen A Pvt', business_type: 'Restaurant', address: '1 Test Road, Testpur', contact_person: 'Fictional Owner', phone: '9000000101', email: 'owner.a@example.test', description: 'A fictional family restaurant.' },
  website: { needed: 'yes', purpose: 'Show the menu and take enquiries', pages: 'Home, Menu, Contact' },
  app: { needed: 'no' }, branding: {}, technical: {}, additional: { priority: 'high', timeline: 'Within 2 months' },
};

beforeAll(async () => {
  await resetDatabase();
  await makeUser('super_admin'); await makeUser('sales'); await makeUser('finance');
  [boss, sales] = await Promise.all([session('super_admin@example.test'), session('sales@example.test')]);
  custA = ok(await sales.post('/customers', lead('Kitchen A', '9000000101', 'owner.a@example.test'))).body.id;
  custB = ok(await boss.post('/customers', lead('Kitchen B', '9000000202', 'owner.b@example.test'))).body.id; // owned by someone else, not the salesperson
});
afterEach(() => { vi.restoreAllMocks(); for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM', 'COMMS_TEST_MODE', 'COMMS_TEST_RECIPIENTS', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID']) delete process.env[k]; });
afterAll(async () => { await closeBrowser(); await pool.end(); });

describe('A. customer accounts and authentication', () => {
  it('lets only staff with permission invite, and stores only a hash of the token', async () => {
    const dev = await makeUser('developer');
    expect((await (await session(dev.email)).post(`/customers/${custA}/portal/invite`, { email: 'x@example.test', name: 'X' })).status).toBe(403);
    const r = ok(await sales.post(`/customers/${custA}/portal/invite`, { email: 'Owner.A@example.test', name: 'Owner A' })).body;
    expect(r.link).toContain('/customer/activate?token=');
    const inv = await one('customer_invites', { customer_id: custA });
    expect(JSON.stringify(inv)).not.toContain(tokenOf(r.link));
    ids.inviteA = tokenOf(r.link) as any;
    const rb = ok(await boss.post(`/customers/${custB}/portal/invite`, { email: 'owner.b@example.test', name: 'Owner B' })).body;
    ids.inviteB = tokenOf(rb.link) as any;
  });
  it('activates with a single-use invitation and refuses reuse or expiry', async () => {
    a = customer(); b = customer();
    expect(ok(await a.get(`/c/auth/invite?token=${ids.inviteA}`)).body.business).toBe('Kitchen A Pvt (fictional)');
    expect((await a.post('/c/auth/activate', { token: ids.inviteA, password: 'short' })).status).toBe(422);
    const me = ok(await a.post('/c/auth/activate', { token: ids.inviteA, password: PW })).body;
    expect(me.customer.id).toBe(custA);
    expect((await customer().post('/c/auth/activate', { token: ids.inviteA, password: PW })).status).toBe(422); // single use
    ok(await b.post('/c/auth/activate', { token: ids.inviteB, password: PW }));
    await insert('customer_invites', { customer_id: custA, email: 'late@example.test', name: 'Late', token_hash: (await import('../server/auth')).sha('expired-token'), expires_at: new Date(Date.now() - 1000), used_at: null });
    expect((await customer().post('/c/auth/activate', { token: 'expired-token', password: PW })).status).toBe(422);
    const acc = await one('customer_accounts', { email: 'owner.a@example.test' });
    expect(acc!.password_hash).toMatch(/^scrypt\$/);
  });
  it('signs in, refuses a wrong password, and keeps customer and employee sessions apart', async () => {
    const c = customer();
    expect((await c.post('/c/auth/login', { email: 'owner.a@example.test', password: 'Wrong-pass-123' })).status).toBe(401);
    ok(await c.post('/c/auth/login', { email: 'owner.a@example.test', password: PW }));
    expect((await c.get('/customers')).status).toBe(401);          // customer cookie never works on staff routes
    expect((await sales.get('/c/dashboard')).status).toBe(401);     // staff cookie never works on customer routes
    expect((await request(app).get('/api/c/dashboard')).status).toBe(401);
    ok(await c.post('/c/auth/logout'));
    expect((await c.get('/c/dashboard')).status).toBe(401);
  });
  it('signs out other devices when the password changes', async () => {
    const other = customer();
    ok(await other.post('/c/auth/login', { email: 'owner.b@example.test', password: PW }));
    ok(await b.post('/c/auth/change-password', { current: PW, password: PW + 'x1' }));
    expect((await other.get('/c/dashboard')).status).toBe(401);
    ok(await b.get('/c/dashboard'));
  });
});

describe('B–F, Q. customer data isolation', () => {
  beforeAll(async () => {
    const crd = await insert('crds', { customer_id: custB, cycle: 1, version: 1, status: 'customer_review', content: { project_title: 'B', modules: [], functional: [], acceptance: [] } });
    ids.crdB = crd.id;
    ids.quoteB = (await insert('quotations', { number: 'Q-TEST-B', customer_id: custB, cycle: 1, status: 'sent', title: 'B quote', items: [{ kind: 'module', desc: 'POS', qty: 1, unit_price: 1000 }], total: 1000, milestones: [{ title: 'All', percent: 100 }], valid_until: '2099-01-01' })).id;
    ids.invoiceB = (await insert('invoices', { number: 'INV-TEST-B', customer_id: custB, invoice_date: '2026-01-01', due_date: '2099-01-01', items: [{ desc: 'POS', qty: 1, unit_price: 1000 }], tax: 0, total: 1000, status: 'issued' })).id;
    ids.projectB = (await insert('projects', { code: 'PRJ-TEST-B', name: 'B project', customer_id: custB, cycle: 1, quotation_id: ids.quoteB, agreement_id: 999001, crd_id: crd.id, stage: 'development' })).id;
    ids.fileB = ok(await b.upload('/c/uploads', { category: 'design' })).body.id;
    ids.ticketB = ok(await b.post('/c/tickets', { title: 'B problem', description: 'Fictional', category: 'other' })).body.id;
  });
  it('B. profile: each customer sees only their own business', async () => {
    expect(ok(await a.get('/c/profile')).body.restaurant_name).toBe('Kitchen A');
    expect(ok(await a.get('/c/dashboard')).body.business).toContain('Kitchen A');
  });
  it('C. projects: B’s project never appears for A', async () => {
    expect(ok(await a.get('/c/project')).body.project).toBeNull();
    expect(ok(await b.get('/c/project')).body.project.code).toBe('PRJ-TEST-B');
  });
  it('D. documents: A cannot download B’s file by id', async () => {
    expect((await a.get(`/c/files/${ids.fileB}`)).status).toBe(404);
    expect((await b.get(`/c/files/${ids.fileB}`)).status).toBe(200);
    expect(ok(await a.get('/c/documents')).body.files.map((f: any) => f.id)).not.toContain(ids.fileB);
  });
  it('E, Q. invoices: A cannot see B’s invoice or its PDF', async () => {
    expect(ok(await a.get('/c/billing')).body.invoices).toEqual([]);
    expect((await a.get(`/c/invoices/${ids.invoiceB}/pdf`)).status).toBe(404);
    expect(ok(await b.get('/c/billing')).body.invoices.map((i: any) => i.number)).toEqual(['INV-TEST-B']);
  });
  it('F. approvals: A cannot respond to B’s quotation or specification', async () => {
    expect((await a.post(`/c/quotations/${ids.quoteB}/respond`, { decision: 'approve' })).status).toBe(404);
    expect((await a.post(`/c/specifications/${ids.crdB}/respond`, { decision: 'approve' })).status).toBe(404);
    expect((await a.get(`/c/quotations/${ids.quoteB}/pdf`)).status).toBe(404);
    ok(await b.post(`/c/quotations/${ids.quoteB}/respond`, { decision: 'approve' }));
    const rec = await one('customer_approvals', { entity_type: 'quotation', entity_id: ids.quoteB });
    expect(rec).toMatchObject({ customer_id: custB, decision: 'approve', account_email: 'owner.b@example.test' });
    expect((await b.post(`/c/quotations/${ids.quoteB}/respond`, { decision: 'approve' })).status).toBe(409);
    expect((await one('quotations', { id: ids.quoteB }))!.status).toBe('sent'); // a portal click is not a signed acceptance
  });
  it('S. tickets: A cannot read or reply to B’s ticket', async () => {
    expect((await a.get(`/c/tickets/${ids.ticketB}`)).status).toBe(404);
    expect((await a.post(`/c/tickets/${ids.ticketB}/messages`, { body: 'hi' })).status).toBe(404);
    expect(ok(await a.get('/c/tickets')).body).toEqual([]);
  });
  it('hides internal files until staff share them', async () => {
    const f = ok(await sales.upload(custA, 'customer')).body.id;
    expect((await a.get(`/c/files/${f}`)).status).toBe(404);
    ok(await sales.post(`/attachments/${f}/share`, { visibility: 'customer', category: 'proposal' }));
    expect((await a.get(`/c/files/${f}`)).status).toBe(200);
  });
  it('refuses passwords typed into customer forms', async () => {
    expect((await a.post('/c/tickets', { title: 'Hosting', description: 'cpanel password: hunter2secret', category: 'other' })).status).toBe(422);
  });
});

describe('I, J. requirement workspace', () => {
  let rev = 0;
  it('saves drafts on the server and refuses a stale save from another device', async () => {
    rev = ok(await a.get('/c/requirements')).body.rev;
    const r = ok(await a.put('/c/requirements', { rev, data: { business: { business_name: 'Kitchen A Pvt' } } })).body;
    const phone2 = customer(); ok(await phone2.post('/c/auth/login', { email: 'owner.a@example.test', password: PW }));
    expect(ok(await phone2.get('/c/requirements')).body.data.business.business_name).toBe('Kitchen A Pvt'); // continues on another device
    expect((await a.put('/c/requirements', { rev, data: {} })).status).toBe(409);
    rev = r.rev;
  });
  it('lists missing answers, then accepts a complete submission as version 1', async () => {
    const bad = await a.post('/c/requirements/submit', { rev });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.details.errors)).toEqual(expect.arrayContaining(['business', 'website', 'additional']));
    rev = ok(await a.put('/c/requirements', { rev, data: FULL })).body.rev;
    expect(ok(await a.post('/c/requirements/submit', { rev })).body.version).toBe(1);
    expect((await a.put('/c/requirements', { rev: rev + 1, data: FULL })).status).toBe(409); // locked while under review
    expect(await count('comm_events', { event: 'requirements_submitted', customer_id: custA })).toBe(1);
  });
  it('lets staff ask for more information, keeps version history, and accepts version 2', async () => {
    ok(await sales.post(`/customers/${custA}/requirements/review`, { action: 'request_changes', note: 'Please list the menu categories' }));
    const r = ok(await a.get('/c/requirements')).body;
    expect(r.status).toBe('changes_requested');
    expect(r.review_note).toBe('Please list the menu categories');
    rev = ok(await a.put('/c/requirements', { rev: r.rev, data: { ...FULL, additional: { ...FULL.additional, description: 'Categories: starters, mains' } } })).body.rev;
    expect(ok(await a.post('/c/requirements/submit', { rev })).body.version).toBe(2);
    expect((await find('customer_requirement_versions', { customer_id: custA })).map((v) => v.version).sort()).toEqual([1, 2]);
    expect((await sales.get(`/customers/${custB}/portal`)).status).toBe(404); // salesman ownership still applies
    ok(await boss.post(`/customers/${custA}/requirements/review`, { action: 'approve' }));
    expect(ok(await a.get('/c/requirements')).body.status).toBe('approved');
  });
});

describe('K, L, M, N, O. workflow and communication engine', () => {
  it('K. shows progress from stored records', async () => {
    const d = ok(await a.get('/c/dashboard')).body;
    expect(d.stages).toHaveLength(16);
    expect(d.stages[0].done).toBe(true);
    expect(d.overall).toBeGreaterThan(0);
  });
  it('L. never creates duplicate notifications for the same event', async () => {
    await emit('feedback_request', custA, {}, 'dup-test-1');
    await emit('feedback_request', custA, {}, 'dup-test-1');
    expect(await count('comm_events', { key: 'dup-test-1' })).toBe(1);
    expect(await count('comm_outbox', { event_key: 'dup-test-1' })).toBe(1); // one email (WhatsApp skipped below)
  });
  it('O. respects opt-out and requires WhatsApp consent', async () => {
    const wa = await one('comm_outbox', { event_key: 'portal_invitation:1', channel: 'whatsapp' });
    expect(wa?.status ?? 'skipped').toBe('skipped');
    ok(await a.put('/c/preferences', { email_enabled: false }));
    await emit('feedback_request', custA, {}, 'optout-1');
    expect((await one('comm_outbox', { event_key: 'optout-1', channel: 'email' }))!.status).toBe('skipped');
    ok(await a.put('/c/preferences', { email_enabled: true, whatsapp_consent: true }));
    await emit('demo_ready', custA, {}, 'consent-1');
    expect((await one('comm_outbox', { event_key: 'consent-1', channel: 'whatsapp' }))!.status).toBe('pending');
  });
  it('never marks a message sent without a provider, and test mode blocks real recipients', async () => {
    await processOutbox(200);
    expect(await count('comm_outbox', { status: 'sent' })).toBe(0);
    expect(await count('comm_outbox', { status: 'not_configured' })).toBeGreaterThan(0);
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_FROM: 'zen@example.test' }); // test mode stays ON by default
    await (await col('comm_outbox')).updateMany({ status: 'not_configured' }, { $set: { next_attempt_at: new Date(0) } });
    await processOutbox(200);
    expect((await one('comm_outbox', { event_key: 'consent-1', channel: 'email' }))!.status).toBe('skipped');
    expect(await count('comm_outbox', { status: 'sent' })).toBe(0);
  });
  it('M. retries a failed email with backoff, stops after 5 attempts, and admin can retry', async () => {
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', SMTP_FROM: 'zen@example.test', COMMS_TEST_MODE: 'false' });
    await emit('feedback_request', custA, {}, 'retry-email');
    const out = await col('comm_outbox');
    for (let i = 1; i <= 5; i++) {
      await out.updateOne({ event_key: 'retry-email', channel: 'email' }, { $set: { next_attempt_at: new Date(0) } });
      await processOutbox(50);
      const m = (await one('comm_outbox', { event_key: 'retry-email', channel: 'email' }))!;
      expect(m.attempts).toBe(i);
      expect(m.status).toBe(i < 5 ? 'retry' : 'failed');
      expect(m.last_error).toBeTruthy();
    }
    const m = (await one('comm_outbox', { event_key: 'retry-email', channel: 'email' }))!;
    expect((await sales.post(`/comms/outbox/${m.id}/retry`)).status).toBe(403);
    expect(ok(await boss.post(`/comms/outbox/${m.id}/retry`)).body.status).toBe('retry'); // tried again, failed again, waiting
  }, 60_000);
  it('N. retries a failed WhatsApp message and records the provider error', async () => {
    Object.assign(process.env, { WHATSAPP_TOKEN: 'test-token', WHATSAPP_PHONE_NUMBER_ID: '123456', COMMS_TEST_MODE: 'false' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ error: { message: 'Template not approved' } }), { status: 400 }));
    await emit('project_started', custA, { project: 'A' }, 'retry-wa');
    await (await col('comm_outbox')).updateOne({ event_key: 'retry-wa', channel: 'whatsapp' }, { $set: { next_attempt_at: new Date(0) } });
    await processOutbox(50);
    const m = (await one('comm_outbox', { event_key: 'retry-wa', channel: 'whatsapp' }))!;
    expect(fetchSpy).toHaveBeenCalled();
    expect({ status: m.status, attempts: m.attempts, last_error: m.last_error, reason: m.reason }).toMatchObject({ status: 'retry', attempts: 1, last_error: 'Template not approved' });
    expect(m.to).toBe('919000000101');
  });
  it('shows provider status to Communication Center admins only', async () => {
    expect((await sales.get('/comms/status')).status).toBe(403);
    const s = ok(await boss.get('/comms/status')).body;
    expect(s.email.configured).toBe(false);
    expect(JSON.stringify(s)).not.toContain('test-token');
  });
});

describe('P. payment verification', () => {
  it('shows a payment only after finance records it; customers cannot record payments', async () => {
    expect((await b.post(`/invoices/${ids.invoiceB}/payments`, { amount: 1000, method: 'upi', paid_on: '2026-01-02' })).status).toBe(401);
    expect(ok(await b.get('/c/billing')).body.invoices[0].payment_status).toBe('unpaid');
    const fin = await session('finance@example.test');
    ok(await fin.post(`/invoices/${ids.invoiceB}/payments`, { amount: 1000, method: 'upi', reference: 'UPI-REF-1', paid_on: '2026-01-02' }));
    expect((await fin.post(`/invoices/${ids.invoiceB}/payments`, { amount: 1, method: 'upi', reference: 'UPI-REF-1', paid_on: '2026-01-02' })).status).toBe(409);
    const bill = ok(await b.get('/c/billing')).body;
    expect(bill.invoices[0].payment_status).toBe('paid');
    expect(bill.receipts[0]).toMatchObject({ reference: 'UPI-REF-1', amount: 1000, verified: true });
    expect(await count('comm_events', { event: 'payment_verified', customer_id: custB })).toBe(1);
  });
});

describe('R. generated documents', () => {
  it('generates a versioned user manual from the approved scope, only after release, for that customer only', async () => {
    const req = await insert('requirements', { customer_id: custA, cycle: 1, code: `REQ-${custA}-01`, kind: 'module', module_key: 'pos', title: 'POS Billing', behavior: 'Make bills quickly', need: 'required' });
    const crd = await insert('crds', { customer_id: custA, cycle: 1, version: 1, status: 'approved', content: { modules: [{ code: req.code }], functional: [], acceptance: [] } });
    const pr = await insert('projects', { code: 'PRJ-TEST-A', name: 'A project', customer_id: custA, cycle: 1, quotation_id: 1, agreement_id: 999002, crd_id: crd.id, stage: 'development', delivery: { version: '1.0', delivery_date: '2026-12-01' } });
    expect((await boss.post(`/projects/${pr.id}/documents`, { kind: 'manual' })).status).toBe(422);
    await (await col('projects')).updateOne({ id: pr.id }, { $set: { stage: 'delivered' } });
    const m1 = ok(await boss.post(`/projects/${pr.id}/documents`, { kind: 'manual' })).body;
    const m2 = ok(await boss.post(`/projects/${pr.id}/documents`, { kind: 'manual' })).body;
    expect([m1.version, m2.version, m1.visibility]).toEqual([1, 2, 'customer']);
    const pdf = await a.get(`/c/files/${m2.id}`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((await b.get(`/c/files/${m2.id}`)).status).toBe(404);
    const stored = await one('attachments', { id: m2.id });
    expect((await storage.get(stored!.storage_key)).subarray(0, 4).toString()).toBe('%PDF');
    for (const kind of ['requirements', 'uat', 'completion', 'handover']) ok(await boss.post(`/projects/${pr.id}/documents`, { kind }));
    expect((await one('attachments', { kind: 'handover', entity_id: pr.id }))!.visibility).toBe('internal');
    expect(await count('comm_events', { event: 'manual_available', customer_id: custA })).toBe(2);
  }, 120_000);
});

describe('S, T. support and audit', () => {
  it('keeps internal notes private and allows reopening only resolved tickets', async () => {
    const t = ok(await a.post('/c/tickets', { title: 'Menu price wrong', description: 'Paneer price shows 0', category: 'data', priority: 'high' })).body.id;
    const support = await session((await makeUser('support')).email);
    ok(await boss.post(`/tickets/${t}/messages`, { body: 'Internal: check the import script', internal: true }));
    ok(await boss.post(`/tickets/${t}/messages`, { body: 'We are fixing the price now.' }));
    const view = ok(await a.get(`/c/tickets/${t}`)).body;
    expect(view.messages.map((m: any) => m.body)).toEqual(['Paneer price shows 0', 'We are fixing the price now.']);
    expect((await a.post(`/c/tickets/${t}/reopen`, { reason: 'x' })).status).toBe(409);
    expect((await support.patch(`/tickets/${t}`, { status: 'in_progress' })).status).toBe(200);
    ok(await support.patch(`/tickets/${t}`, { status: 'resolved', resolution: 'Price corrected' }));
    ok(await a.post(`/c/tickets/${t}/reopen`, { reason: 'Still wrong on the website' }));
    expect((await one('tickets', { id: t }))!.status).toBe('in_progress');
  });
  it('T. records customer security events in the audit log', async () => {
    const actions = (await find('audit_logs', { customer_account_id: { $ne: null } })).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['customer.activated', 'customer.login', 'customer.login_failed', 'customer.logout', 'customer.password_changed', 'customer.download', 'customer.requirements_submitted', 'customer.quotation_approve', 'customer.ticket_create', 'customer.upload']));
  });
});
