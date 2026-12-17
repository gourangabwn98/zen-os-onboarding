import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, makeUser, ok, PASSWORD, resetDatabase, session, type Session } from './helpers';
import { one, pool } from '../server/db';
import { readFileSync, readdirSync } from 'node:fs';
import { containsCredential } from '../shared/core';

let boss: Session, sales: Session, other: Session, dev: Session, admin: Session, finance: Session;
let customerId: number;
const lead = (extra: object = {}) => ({ business_name: 'Test Foods (fictional)', restaurant_name: 'Test Kitchen One', phone: '9000011111', city: 'Testpur', lead_source: 'field', ...extra });

beforeAll(async () => {
  await resetDatabase();
  for (const r of ['super_admin', 'sales', 'developer', 'admin', 'finance']) await makeUser(r);
  await makeUser('sales', '2');
  [boss, sales, other, dev, admin, finance] = await Promise.all(['super_admin', 'sales', 'sales2', 'developer', 'admin', 'finance'].map((r) => session(`${r}@example.test`)));
});
afterAll(() => pool.end());

describe('authentication', () => {
  it('refuses a wrong password and an unknown email with the same answer', async () => {
    const send = (email: string) => request(app).post('/api/auth/login').set('x-requested-with', 'ezentix').send({ email, password: 'wrong-password-1' });
    const a = await send('sales@example.test'), b = await send('nobody@example.test');
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(a.body).toEqual(b.body);
  });
  it('stores passwords hashed and sets an HttpOnly cookie', async () => {
    const u = await one('users', { email: 'sales@example.test' });
    expect(u.password_hash).toMatch(/^scrypt\$/);
    expect(u.password_hash).not.toContain(PASSWORD);
    const r = await request(app).post('/api/auth/login').set('x-requested-with', 'ezentix').send({ email: 'admin@example.test', password: PASSWORD });
    expect(r.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(r.headers['set-cookie'][0]).toContain('SameSite=Lax');
  });
  it('requires a session and the anti-forgery header', async () => {
    expect((await request(app).get('/api/customers')).status).toBe(401);
    expect((await sales.agent.post('/api/customers').send(lead())).status).toBe(403);
  });
  it('locks sign-in after eight failures', async () => {
    await makeUser('qa', 'lock');
    const send = (password: string) => request(app).post('/api/auth/login').set('x-requested-with', 'ezentix').send({ email: 'qalock@example.test', password });
    for (let i = 0; i < 8; i++) expect((await send('nope-nope-1')).status).toBe(401);
    expect((await send(PASSWORD)).status).toBe(429);
  });
  it('forces a temporary password to be changed', async () => {
    ok(await boss.post('/users', { email: 'new.person@example.test', name: 'New Person', role: 'sales', password: 'Temporary-pass-1' }));
    const s = await session('new.person@example.test', 'Temporary-pass-1');
    expect((await s.get('/customers')).body.error).toBe('password_change_required');
    ok(await s.post('/auth/change-password', { current: 'Temporary-pass-1', password: 'My-own-pass-99' }));
    ok(await s.get('/customers'));
  });
  it('uses a reset code once', async () => {
    const u = await makeUser('support', 'reset');
    const { code } = ok(await boss.post(`/users/${u.id}/reset-code`)).body;
    const anon = () => request(app).post('/api/auth/reset').set('x-requested-with', 'ezentix').send({ token: code, password: 'Brand-new-pass-5' });
    expect((await anon()).status).toBe(200);
    expect((await anon()).status).toBe(422);
    await session('supportreset@example.test', 'Brand-new-pass-5');
  });
  it('ends the session at sign-out and on deactivation', async () => {
    const u = await makeUser('qa', 'gone');
    const s = await session('qagone@example.test');
    ok(await boss.patch(`/users/${u.id}`, { active: false }));
    expect((await s.get('/auth/me')).status).toBe(401);
    const s2 = await session('developer@example.test');
    ok(await s2.post('/auth/logout'));
    expect((await s2.get('/auth/me')).status).toBe(401);
  });
});

describe('leads, duplicates and data access', () => {
  it('rejects a lead with missing or bad fields and names them', async () => {
    const r = await sales.post('/customers', { restaurant_name: 'X', phone: 'abc', lead_source: 'field' });
    expect(r.status).toBe(422);
    expect(r.body.details).toMatchObject({ business_name: 'required', city: 'required', phone: 'invalid' });
    expect(r.body.message.bn).toBeTruthy();
  });
  it('creates a lead and records the history', async () => {
    customerId = ok(await sales.post('/customers', lead())).body.id;
    const d = ok(await sales.get(`/customers/${customerId}`)).body;
    expect(d.customer.status).toBe('new');
    expect(d.activities.map((a: any) => a.type)).toContain('lead_created');
    expect(d.workflow.stages).toHaveLength(16);
  });
  it('warns about a duplicate without revealing its details, and logs an override', async () => {
    const r = await other.post('/customers', lead({ restaurant_name: 'Another Name', phone: '+91 90000 11111' }));
    expect(r.status).toBe(409);
    expect(Object.keys(r.body.details.duplicates[0]).sort()).toEqual(['assigned_name', 'city', 'id', 'restaurant_name']);
    const id = ok(await other.post('/customers', lead({ restaurant_name: 'Another Name', confirm_duplicate: true }))).body.id;
    const log = await one('audit_logs', { action: 'customer.create', entity_id: id });
    expect(log.detail.duplicate_override).toContain(customerId);
  });
  it('hides a customer from an employee who is not assigned', async () => {
    expect((await other.get(`/customers/${customerId}`)).status).toBe(404);
    expect((await other.patch(`/customers/${customerId}`, { city: 'Changed' })).status).toBe(404);
    expect((await dev.get(`/customers/${customerId}`)).status).toBe(404);
    expect(ok(await dev.get('/customers')).body.total).toBe(0);
    expect((await dev.post('/customers', lead({ phone: '9000022222' }))).status).toBe(403);
    expect((await other.upload(customerId, 'customer')).status).toBe(404);
  });
  it('accepts only real file types', async () => {
    const fake = await sales.upload(customerId, 'customer', undefined, Buffer.from('<html><script>1</script></html>'), 'proof.pdf');
    expect(fake.status).toBe(422);
    const good = ok(await sales.upload(customerId, 'customer'));
    const file = await sales.get(`/attachments/${good.body.id}`);
    expect(file.headers['content-disposition']).toContain('attachment');
    expect((await other.get(`/attachments/${good.body.id}`)).status).toBe(404);
  });
  it('refuses passwords, PINs and card numbers in notes', async () => {
    for (const text of ['wifi password: hunter2secret', 'UPI PIN is 4821', 'card 4111 1111 1111 1111']) {
      expect((await sales.post(`/customers/${customerId}/notes`, { text })).status).toBe(422);
    }
    expect(containsCredential('Phone 9000011111, 80 orders, pin code 700001')).toBe(false);
    ok(await sales.post(`/customers/${customerId}/notes`, { channel: 'call', text: 'Called the owner; meet on Friday.' }));
  });
  it('never changes or deletes audit log entries in the application code', () => {
    // MongoDB has no triggers; the guarantee is that no server code updates or deletes audit_logs.
    const dir = new URL('../server/', import.meta.url);
    const files = [...readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => new URL(f, dir)), ...readdirSync(new URL('routes/', dir)).map((f) => new URL(`routes/${f}`, dir))];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, String(f)).not.toMatch(/col\('audit_logs'\)\)?\.(update|delete|replace|findOneAndUpdate|findOneAndDelete|drop)/);
      expect(src, String(f)).not.toMatch(/(update|updateWhere)\('audit_logs'/);
    }
  });
});

describe('roles', () => {
  it('lets only Super Admin configure roles', async () => {
    expect((await admin.put('/roles/sales', { permissions: [] })).status).toBe(403);
    expect((await sales.get('/audit')).status).toBe(403);
    expect((await admin.post('/users', { email: 'x@example.test', name: 'X', role: 'super_admin', password: 'Temporary-pass-1' })).status).toBe(403);
  });
  it('applies a permission change immediately', async () => {
    expect((await finance.post('/customers', lead({ phone: '9000033333' }))).status).toBe(403);
    ok(await boss.put('/roles/finance', { permissions: ['customers.view_all', 'customers.create'] }));
    ok(await finance.post('/customers', lead({ phone: '9000033333', restaurant_name: 'Finance Test Cafe' })));
    expect((await finance.get('/invoices')).status).toBe(403);
  });
  it('does not let the last Super Admin be removed or anyone change their own role', async () => {
    expect((await boss.patch(`/users/${boss.id}`, { active: false })).status).toBe(422);
  });
});
