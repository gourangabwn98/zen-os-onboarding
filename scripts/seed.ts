/** DEVELOPMENT ONLY. Demo users and clearly fictional restaurants. */
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { migrate } from '../server/migrate';
import { createApp } from '../server/app';
import { hashPassword, assertStrong } from '../server/auth';
import { insert, one, pool } from '../server/db';
import { ROLES } from '../shared/core';
import { demoVisit } from '../tests/fixtures';

if (process.env.NODE_ENV === 'production') { console.error('Refusing to seed demo data in production.'); process.exit(1); }
await migrate();
const password = process.env.SEED_PASSWORD || `Demo-${randomBytes(9).toString('base64url')}-7`;
assertStrong(password);
if (await one('users', { email: /^demo\..*@example\.test$/ })) { console.log('Demo data already present. Nothing changed.'); await pool.end(); process.exit(0); }
const hash = await hashPassword(password);
for (const [role, label] of ROLES)
  await insert('users', { email: `demo.${role}@example.test`, name: `Demo ${label[0]}`, role, password_hash: hash, must_change_password: false });

const server = createApp().listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
let cookie = '';
async function call(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'ezentix', cookie }, body: body ? JSON.stringify(body) : undefined });
  if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie')!.split(';')[0];
  const json: any = await r.json();
  if (!r.ok) throw new Error(`${path}: ${JSON.stringify(json)}`);
  return json;
}
await call('/auth/login', { email: 'demo.sales@example.test', password });
const lead = (n: number, name: string, city: string) => call('/customers', { business_name: `${name} (fictional)`, restaurant_name: name, phone: `900000000${n}`, city, lead_source: 'field', notes: 'Demo record. Not a real business.' });
const a = await lead(1, 'Demo Restaurant Alpha', 'Demo Town');
await lead(2, 'Demo Cafe Beta', 'Sample City');
await lead(3, 'Demo Dhaba Gamma', 'Test Nagar');
const visit = await call(`/customers/${a.id}/visits`, {});
await call(`/visits/${visit.id}/submit`, { data: demoVisit() });
// A fictional customer login for the Customer Portal (same demo password). Real customers are invited from the Admin Panel.
await insert('customer_accounts', { customer_id: a.id, email: 'demo.customer@example.test', name: 'Demo Customer', phone: null, role: 'owner', language: 'en', password_hash: hash, active: true, created_at: new Date(), updated_at: new Date(), last_login_at: null });
server.close();
await pool.end();
console.log(`\nDemo staff accounts: demo.<role>@example.test  (roles: ${ROLES.map((r) => r[0]).join(', ')})\nDemo customer account (Customer Portal): demo.customer@example.test\nPassword for all demo accounts: ${password}\n`);
