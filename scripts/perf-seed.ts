/**
 * Builds a LARGE fictional dataset for performance measurement. It wipes the target database first, so it refuses
 * any database whose name does not end in "_perf". Never point it at real data.
 *
 *   MONGODB_DB=ezentix_perf npx tsx scripts/perf-seed.ts            (SCALE=1 → 20 000 customers)
 *
 * Users (password Perf-pass-2026): admin@perf.test, sales1..sales20@perf.test, finance@perf.test, and a customer
 * portal account owner1@perf.test.
 */
import { col, getDb, pool } from '../server/db';
import { migrate } from '../server/migrate';
import { hashPassword } from '../server/auth';

const db = await getDb();
if (!db.databaseName.endsWith('_perf')) throw new Error(`Refusing to wipe "${db.databaseName}" (name must end in _perf)`);
await db.dropDatabase();
await migrate();
const SCALE = Number(process.env.SCALE || 1);
const N = { sales: 20, customers: 20000 * SCALE };
const pw = await hashPassword('Perf-pass-2026');
const now = Date.now();
const ago = (days: number) => new Date(now - days * 86400000);
const dayStr = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const pick = <T,>(a: T[], i: number) => a[i % a.length];
let seq: Record<string, number> = {};
const id = (t: string) => (seq[t] = (seq[t] ?? 0) + 1);
async function put(table: string, rows: any[]) {
  for (let i = 0; i < rows.length; i += 5000) await (await col(table)).insertMany(rows.slice(i, i + 5000), { ordered: false });
}

const users = [
  { id: id('users'), email: 'admin@perf.test', name: 'Perf Admin', role: 'super_admin' },
  ...Array.from({ length: N.sales }, (_, i) => ({ id: id('users'), email: `sales${i + 1}@perf.test`, name: `Perf Sales ${i + 1}`, role: 'sales' })),
  { id: id('users'), email: 'finance@perf.test', name: 'Perf Finance', role: 'finance' },
].map((u) => ({ ...u, password_hash: pw, active: true, must_change_password: false, language: 'en', onboarded_at: new Date(), created_at: new Date(), updated_at: new Date() }));
await put('users', users);
const sales = users.filter((u) => u.role === 'sales').map((u) => u.id);
const admin = users[0].id;

const STATUSES = ['new', 'contacted', 'interested', 'meeting_scheduled', 'site_visit_completed', 'requirement_collection', 'quotation_sent', 'negotiation', 'won', 'lost'];
const customers: any[] = [], activities: any[] = [], followups: any[] = [], visits: any[] = [], notifications: any[] = [], audits: any[] = [], reqs: any[] = [];
const crds: any[] = [], quotes: any[] = [], agreements: any[] = [], projects: any[] = [], invoices: any[] = [], payments: any[] = [], tickets: any[] = [], comms: any[] = [];
for (let i = 0; i < N.customers; i++) {
  const owner = sales[i % sales.length];
  const created = ago(i % 400);
  const status = pick(STATUSES, i * 7);
  const c = { id: id('customers'), restaurant_name: `Perf Business ${i + 1}`, business_name: `Perf Business ${i + 1}`, owner_name: 'Fictional Owner', contact_person: 'Fictional Contact', phone: `9${String(100000000 + i).padStart(9, '0')}`, phone_norm: `9${String(100000000 + i).padStart(9, '0')}`,
    city: pick(['Kolkata', 'Howrah', 'Siliguri', 'Durgapur', 'Asansol'], i), lead_source: 'field', status, is_customer: status === 'won', converted_at: status === 'won' ? ago(i % 60) : null, cycle: 1,
    assigned_to: owner, created_by: owner, updated_by: owner, business_category: pick(['restaurant', 'retail', 'healthcare', 'education', 'service'], i), followup_date: null,
    android_requested: false, android_status: 'not_assessed', created_at: created, updated_at: ago(i % 30) };
  customers.push(c);
  for (let k = 0; k < 10; k++) activities.push({ id: id('activities'), customer_id: c.id, type: pick(['call', 'note', 'status', 'meeting', 'updated', 'file'], k + i), summary: `Fictional activity ${k + 1}`, user_id: owner, created_at: ago((i + k) % 120) });
  for (let k = 0; k < 2; k++) followups.push({ id: id('followups'), customer_id: c.id, due_date: dayStr(ago(((i + k * 13) % 40) - 20)), assigned_to: owner, note: 'Fictional follow-up', created_by: owner,
    done_at: k === 0 && i % 3 === 0 ? ago(i % 20) : null, done_by: k === 0 && i % 3 === 0 ? owner : null, outcome: k === 0 && i % 3 === 0 ? 'Spoke' : null, created_at: ago(30) });
  if (i % 2 === 0) {
    const submitted = i % 4 === 0;
    const v = { id: id('visits'), customer_id: c.id, cycle: 1, employee_id: owner, status: submitted ? 'submitted' : 'draft', data: { info: { purpose: 'Fictional' } }, version: 3,
      steps: { intro: { status: 'completed' }, business: { status: submitted ? 'completed' : 'in_progress' } }, reference: submitted ? `VIS-2026-${c.id}` : null,
      review_status: submitted ? pick(['pending', 'approved', 'approved'], i) : 'not_submitted', submitted_at: submitted ? ago(i % 90) : null, created_at: ago(i % 90), updated_at: ago(i % 30) };
    visits.push(v);
    if (submitted) for (let k = 0; k < 2; k++) reqs.push({ id: id('requirements'), customer_id: c.id, cycle: 1, visit_id: v.id, code: `REQ-${c.id}-0${k + 1}`, kind: 'module', module_key: pick(['pos', 'kds'], k), title: 'Fictional requirement', need: 'required', priority: 'high', feasibility: 'not_assessed', approval_status: 'pending', active: true, created_at: ago(10), updated_at: ago(10) });
  }
  if (i % 4 === 0 && i % 8 === 0) crds.push({ id: id('crds'), customer_id: c.id, cycle: 1, version: 1, status: pick(['internal_review', 'customer_review', 'approved'], i), content: { modules: [], functional: [] }, created_at: ago(20), updated_at: ago(20) });
  if (i % 16 === 0) {
    const q = { id: id('quotations'), customer_id: c.id, cycle: 1, number: `Q-2026-${i}`, version: 1, title: 'Fictional quotation', status: pick(['sent', 'accepted', 'negotiation', 'approved'], i / 16), total: 50000 + i, items: [], discount: 0, tax_rate: 18, superseded: false, sent_at: ago(i % 30), created_at: ago(30), updated_at: ago(10) };
    quotes.push(q);
    if (q.status === 'accepted') {
      const ag = { id: id('agreements'), customer_id: c.id, cycle: 1, quotation_id: q.id, signatory: 'Fictional', signed_on: dayStr(ago(5)), method: 'signed_document', status: 'accepted', created_at: ago(5) };
      agreements.push(ag);
      const p = { id: id('projects'), code: `PRJ-2026-${c.id}`, name: 'Fictional project', customer_id: c.id, cycle: 1, agreement_id: ag.id, stage: pick(['development', 'internal_testing', 'delivered'], i / 64), handover: {}, delivery: {}, created_at: ago(5), updated_at: ago(2) };
      projects.push(p);
      const inv = { id: id('invoices'), number: `INV-2026-${c.id}`, customer_id: c.id, project_id: p.id, items: [{ kind: 'module', desc: 'Fictional', qty: 1, unit_price: 40000 }], subtotal: 40000, total: 47200, discount: 0, tax_rate: 18, status: 'issued', issue_date: dayStr(ago(10)), due_date: dayStr(ago(i % 2 ? -10 : 5)), created_at: ago(10), updated_at: ago(10) };
      invoices.push(inv);
      if (i % 32 === 0) payments.push({ id: id('payments'), invoice_id: inv.id, customer_id: c.id, amount: 20000, currency: 'INR', method: 'upi', paid_on: dayStr(ago(3)), recorded_by: users[users.length - 1].id, verification: 'staff_verified', created_at: ago(3) });
    }
  }
  if (i % 10 === 0) tickets.push({ id: id('tickets'), customer_id: c.id, title: 'Fictional ticket', category: 'printing', priority: 'medium', status: pick(['open', 'in_progress', 'resolved'], i), created_at: ago(i % 40), updated_at: ago(2) });
  if (i % 4 === 0) comms.push({ id: id('comm_outbox'), event_key: `perf:${c.id}`, event: 'quotation_shared', channel: 'email', customer_id: c.id, to: 'fictional@example.test', lang: 'en', subject: 'Fictional', body: 'x', status: 'not_configured', attempts: 0, created_at: ago(5) });
}
for (const u of sales) for (let k = 0; k < 1000; k++) notifications.push({ id: id('notifications'), user_id: u, kind: 'followup_due', message_en: 'Fictional reminder', message_bn: 'Fictional reminder', link: '/customers/1', read_at: k > 20 ? ago(1) : null, dedupe: null, created_at: ago(k % 60) });
for (let k = 0; k < 300000; k++) audits.push({ id: id('audit_logs'), user_id: pick(users, k).id, action: 'perf.event', entity_type: 'customer', entity_id: (k % N.customers) + 1, detail: null, ip: '127.0.0.1', created_at: ago(k % 200) });

await put('customers', customers); await put('activities', activities); await put('followups', followups); await put('visits', visits); await put('requirements', reqs);
await put('crds', crds); await put('quotations', quotes); await put('agreements', agreements); await put('projects', projects); await put('invoices', invoices); await put('payments', payments);
await put('tickets', tickets); await put('comm_outbox', comms); await put('notifications', notifications); await put('audit_logs', audits);
await put('customer_assignments', customers.map((c) => ({ id: id('customer_assignments'), customer_id: c.id, from_user: null, to_user: c.assigned_to, changed_by: admin, reason: 'Created', created_at: c.created_at })));
// Customer portal account for the first customer that has a project.
const portalCustomer = projects[0]?.customer_id ?? 1;
await put('customer_accounts', [{ id: id('customer_accounts'), customer_id: portalCustomer, email: 'owner1@perf.test', name: 'Fictional Owner', role: 'owner', password_hash: pw, active: true, language: 'en', created_at: new Date() }]);
// Counters so records created later through the app get fresh ids.
const counters = await col('counters');
for (const [t, n] of Object.entries(seq)) await counters.updateOne({ _id: `id:${t}` } as any, { $set: { value: n } }, { upsert: true });
console.log('perf data:', Object.fromEntries(Object.entries(seq)));
await pool.end();
