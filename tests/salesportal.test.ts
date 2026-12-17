/**
 * Salesman Portal API against a real PostgreSQL test database (TEST_DATABASE_URL, name must end in _test).
 * Covers ownership/privacy, step saving and progress, conflicts, submission, admin review and reassignment.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeUser, ok, resetDatabase, session, type Session } from './helpers';
import { count, one, pool } from '../server/db';
import { portalVisit } from './fixtures';
import { STEP_KEYS } from '../shared/salesportal';

let boss: Session, a: Session, b: Session, dev: Session;
let custA: number, custB: number, visitA: number;
const lead = (name: string, phone: string) => ({ business_name: `${name} (fictional)`, restaurant_name: name, phone, city: 'Testpur', lead_source: 'field' });
const d = portalVisit();
const stepBody: Record<string, any> = {
  intro: { data: { info: d.info, portal: d.portal }, customer: { owner_name: 'Fictional Owner', contact_person: 'Fictional Manager', outlets: 1 } },
  business: { data: { profile: d.profile } },
  problems: { data: { portal: d.portal } },
  tech: { data: { tech: d.tech } },
  modules: { data: { modules: d.modules } },
  printers: { data: { printing: d.printing, printers: d.printers } },
  android: { data: { android: d.android } },
  custom: { data: { custom: d.custom } },
  confirm: { data: { info: d.info, portal: d.portal } },
};
let version = 0;
async function step(s: Session, key: string, body: object, complete = true) {
  const r = await s.put(`/sp/visits/${visitA}/steps/${key}`, { ...body, complete, version });
  if (r.status === 200) version = r.body.version;
  return r;
}

beforeAll(async () => {
  await resetDatabase();
  await makeUser('super_admin'); await makeUser('sales', 'a'); await makeUser('sales', 'b'); await makeUser('developer');
  [boss, a, b, dev] = await Promise.all(['super_admin', 'salesa', 'salesb', 'developer'].map((r) => session(`${r}@example.test`)));
  custA = ok(await a.post('/customers', lead('Kitchen A', '9000000001'))).body.id;
  custB = ok(await b.post('/customers', lead('Kitchen B', '9000000002'))).body.id;
});
afterAll(() => pool.end());

describe('ownership and privacy', () => {
  it('lists only the salesperson’s own customers', async () => {
    expect(ok(await a.get('/sp/customers')).body.map((c: any) => c.id)).toEqual([custA]);
    expect(ok(await b.get('/sp/customers')).body.map((c: any) => c.id)).toEqual([custB]);
    expect(ok(await a.get('/customers')).body.rows.map((c: any) => c.id)).toEqual([custA]);
  });
  it('answers “not found” when a salesperson changes the ID in the URL', async () => {
    for (const path of [`/customers/${custB}`, `/sp/customers/${custB}`, `/customers/${custB}/assignments`]) expect((await a.get(path)).status, path).toBe(404);
    expect((await a.post(`/customers/${custB}/visits`)).status).toBe(404);
    expect((await a.post(`/customers/${custB}/followups`, { due_date: '2099-01-01' })).status).toBe(404);
    expect((await a.patch(`/customers/${custB}`, { city: 'Elsewhere' })).status).toBe(404);
  });
  it('keeps the portal and the admin API closed to other roles', async () => {
    expect((await dev.get('/sp/dashboard')).status).toBe(403);
    expect((await a.get('/sales-team')).status).toBe(403);
    expect((await a.get('/sales-team/visits')).status).toBe(403);
  });
});

describe('guided visit', () => {
  it('starts a visit and resumes the same draft', async () => {
    visitA = ok(await a.post(`/customers/${custA}/visits`)).body.id;
    expect(ok(await a.post(`/customers/${custA}/visits`)).body).toEqual({ id: visitA, resumed: true });
    const v = ok(await a.get(`/sp/visits/${visitA}`)).body;
    version = v.version;
    expect(v.progress.percent).toBe(0);
    expect(Object.keys(v.problems)).toEqual([...STEP_KEYS]);
  });
  it('hides another salesperson’s visit and refuses edits to it', async () => {
    expect((await b.get(`/sp/visits/${visitA}`)).status).toBe(404);
    expect((await b.put(`/sp/visits/${visitA}/steps/intro`, { ...stepBody.intro, version })).status).toBe(404);
    expect((await b.post(`/sp/visits/${visitA}/submit`, { version })).status).toBe(404);
  });
  it('saves a draft step as In Progress, and refuses to complete a step with missing answers', async () => {
    const r = ok(await step(a, 'intro', { data: { info: d.info } }, false));
    expect(r.body.status).toBe('in_progress');
    expect(r.body.progress.percent).toBe(0);
    const c = ok(await step(a, 'intro', { data: { info: d.info } }));
    expect(c.body.status).toBe('needs_attention');
    expect(c.body.problems.map((p: any) => p.field)).toEqual(expect.arrayContaining(['introduced', 'contacts']));
  });
  it('refuses a save based on an old version instead of overwriting', async () => {
    const r = await a.put(`/sp/visits/${visitA}/steps/intro`, { ...stepBody.intro, version: version - 1 });
    expect(r.status).toBe(409);
    expect(r.body.details.reason).toBe('stale');
  });
  it('validates customer details sent with step 1', async () => {
    const r = await step(a, 'intro', { data: {}, customer: { phone: 'abc' } });
    expect(r.status).toBe(422);
    expect(r.body.details.customer.phone).toBe('invalid');
  });
  it('lets a step write only its own part of the visit', async () => {
    ok(await step(a, 'business', { data: { profile: d.profile, info: { purpose: 'overwritten?' }, tech: { has_desktop: 'yes' } } }, false));
    const v = ok(await a.get(`/sp/visits/${visitA}`)).body;
    expect(v.data.info.purpose).toBe(d.info.purpose);
    expect(v.data.tech).toEqual({});
  });
  it('completes every step and computes progress from what was saved', async () => {
    let expected = 0;
    for (const k of Object.keys(stepBody)) {
      const r = ok(await step(a, k, stepBody[k]));
      expect(r.body.status, k).toBe('completed');
      expected += 10;
      expect(r.body.progress.percent).toBe(expected);
    }
    const c = await one('customers', { id: custA }, { projection: { owner_name: 1, outlets: 1 } });
    expect(c).toEqual({ owner_name: 'Fictional Owner', outlets: 1 });
    expect(await count('audit_logs', { action: 'visit.step', entity_id: visitA })).toBeGreaterThanOrEqual(9);
  });
  it('shows live progress to management', async () => {
    const rows = ok(await boss.get('/sales-team/visits?status=draft')).body.rows;
    expect(rows.find((r: any) => r.id === visitA).progress.percent).toBe(90);
    const team = ok(await boss.get('/sales-team')).body.people.find((p: any) => p.email === 'salesa@example.test');
    expect(team).toMatchObject({ customers: 1, drafts: 1, submitted: 0 });
  });
  it('submits with a reference, creates the follow-up and updates both dashboards', async () => {
    const r = ok(await a.post(`/sp/visits/${visitA}/submit`, { version }));
    expect(r.body.reference).toMatch(/^VIS-\d{4}-\d{3}$/);
    expect(r.body.followup).toBe('2099-01-15');
    const v = ok(await a.get(`/sp/visits/${visitA}`)).body;
    expect(v).toMatchObject({ status: 'submitted', review_status: 'pending', progress: { percent: 100 } });
    expect(await count('followups', { customer_id: custA, due_date: '2099-01-15' })).toBe(1);
    expect(await count('requirements', { visit_id: visitA })).toBeGreaterThan(0);
    expect(ok(await a.get('/sp/dashboard')).body.counts).toMatchObject({ visits_completed: 1, pending_visits: 0, completed_forms: 1 });
    expect(ok(await boss.get('/sales-team/visits?status=pending')).body.rows.map((x: any) => x.id)).toContain(visitA);
    expect((await a.put(`/sp/visits/${visitA}/steps/intro`, { ...stepBody.intro, version: v.version })).status).toBe(409);
  });
});

describe('review by management', () => {
  it('does not let a salesperson review', async () => {
    expect((await a.post(`/sales-team/visits/${visitA}/review`, { action: 'approve' })).status).toBe(403);
  });
  it('sends a visit back for correction and notifies the salesperson', async () => {
    expect((await boss.post(`/sales-team/visits/${visitA}/review`, { action: 'request_correction', note: 'Printer model missing' })).status).toBe(422);
    ok(await boss.post(`/sales-team/visits/${visitA}/review`, { action: 'request_correction', note: 'Write the exact printer model', steps: ['printers'] }));
    const v = ok(await a.get(`/sp/visits/${visitA}`)).body;
    expect(v).toMatchObject({ status: 'draft', review_status: 'correction_requested' });
    expect(v.steps.printers.status).toBe('needs_attention');
    expect(v.progress.percent).toBe(80);
    expect(ok(await a.get('/notifications')).body.rows.some((n: any) => n.kind === 'visit_correction')).toBe(true);
    expect(ok(await a.get('/sp/dashboard')).body.corrections.map((x: any) => x.id)).toEqual([visitA]);
    version = v.version;
  });
  it('accepts the corrected visit with the same reference, then approval', async () => {
    const before = (await one('visits', { id: visitA }))!.reference;
    ok(await step(a, 'printers', { data: { printing: d.printing, printers: [{ ...d.printers[0], model: 'Fictional TM-80' }] } }));
    const r = ok(await a.post(`/sp/visits/${visitA}/submit`, { version }));
    expect(r.body.reference).toBe(before);
    ok(await boss.post(`/sales-team/visits/${visitA}/review`, { action: 'approve' }));
    expect(ok(await a.get(`/sp/visits/${visitA}`)).body.review_status).toBe('approved');
    expect((await boss.post(`/sales-team/visits/${visitA}/review`, { action: 'approve' })).status).toBe(409);
  });
});

describe('reassignment', () => {
  it('moves the customer, its open follow-ups and access, and keeps the history', async () => {
    ok(await boss.post(`/customers/${custA}/assign`, { user_id: b.id, as: 'owner', reason: 'Territory change' }));
    expect((await a.get(`/customers/${custA}`)).status).toBe(404);
    expect((await a.get(`/sp/visits/${visitA}`)).status).toBe(404);
    expect(ok(await a.get('/sp/customers')).body).toEqual([]);
    expect(ok(await a.get('/followups')).body.filter((f: any) => f.customer_id === custA)).toEqual([]);
    expect(ok(await b.get('/sp/customers')).body.map((c: any) => c.id).sort()).toEqual([custA, custB].sort());
    expect(ok(await b.get('/followups')).body.some((f: any) => f.customer_id === custA)).toBe(true);
    const hist = ok(await boss.get(`/customers/${custA}/assignments`)).body;
    expect(hist[0]).toMatchObject({ from_user: a.id, to_user: b.id, reason: 'Territory change', changed_by_name: 'Test super_admin' });
    expect(hist).toHaveLength(2);
    expect(await count('visits', { customer_id: custA })).toBe(1); // history kept
    expect(ok(await a.get('/notifications')).body.rows.some((n: any) => n.kind === 'lead_reassigned')).toBe(true);
  });
});

describe('preferences', () => {
  it('stores the language per employee', async () => {
    ok(await a.put('/me/language', { language: 'bn' }));
    expect(ok(await a.get('/auth/me')).body.language).toBe('bn');
    expect((await a.put('/me/language', { language: 'fr' })).status).toBe(422);
  });
});
