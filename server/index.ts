import './env'; // must stay first: the other modules read process.env while loading
import { createApp } from './app';
import { config } from './config';
import { migrate } from './migrate';
import { runReminders } from './routes/support';
import { closeBrowser } from './export';
import { insert, one, pool } from './db';
import { processOutbox } from './comms';
import { reconcilePayments } from './payments';
import { assertStrong, hashPassword } from './auth';

/**
 * First Super Admin from ADMIN_EMAIL / ADMIN_NAME / ADMIN_PASSWORD (host environment), for hosts without a shell.
 * Runs only while no active Super Admin exists, so it never changes an existing account. The password must be
 * changed at first sign-in; remove ADMIN_PASSWORD from the host afterwards.
 */
async function bootstrapAdmin() {
  const { ADMIN_EMAIL: email, ADMIN_NAME: name, ADMIN_PASSWORD: password } = process.env;
  if (!email || !password) return;
  if (await one('users', { role: 'super_admin', active: true })) return;
  try { assertStrong(password); } catch { console.error('ADMIN_PASSWORD is too weak (10+ characters, letters and numbers). Super Admin not created.'); return; }
  const lower = email.trim().toLowerCase();
  if (await one('users', { email: lower })) { console.error(`A user with ${lower} already exists but is not an active Super Admin. Nothing changed.`); return; }
  await insert('users', { email: lower, name: name?.trim() || 'Super Admin', role: 'super_admin', password_hash: await hashPassword(password), must_change_password: true });
  console.log(`Super Admin ${lower} created from ADMIN_EMAIL. Change the password at first sign-in, then remove ADMIN_PASSWORD from the host.`);
}

await migrate();
await bootstrapAdmin();
const server = createApp().listen(config.port, () => console.log(`eZentix Ops listening on http://localhost:${config.port}`));
// Expired sessions are removed by MongoDB itself (TTL index on sessions.expires_at).
const tick = () => runReminders().catch((e) => console.error('reminder job', e));
// Customer messages: send what is due every 30 seconds (each message is claimed atomically, so this is safe).
const outbox = setInterval(() => processOutbox().catch((e) => console.error('outbox', e)), 30_000);
// Payments: confirm unfinished orders and refunds with PhonePe, in case a webhook or the customer's return never arrived.
const payments = setInterval(() => reconcilePayments().catch((e) => console.error('payments', (e as Error).message)), 20_000);
tick();
const timer = setInterval(tick, 15 * 60_000);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => { clearInterval(timer); clearInterval(outbox); clearInterval(payments); server.close(async () => { await closeBrowser(); await pool.end(); process.exit(0); }); });
