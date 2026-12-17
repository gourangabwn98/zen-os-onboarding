import { createApp } from './app';
import { config } from './config';
import { migrate } from './migrate';
import { runReminders } from './routes/support';
import { closeBrowser } from './export';
import { pool } from './db';
import { processOutbox } from './comms';

await migrate();
const server = createApp().listen(config.port, () => console.log(`eZentix Ops listening on http://localhost:${config.port}`));
// Expired sessions are removed by MongoDB itself (TTL index on sessions.expires_at).
const tick = () => runReminders().catch((e) => console.error('reminder job', e));
// Customer messages: send what is due every 30 seconds (each message is claimed atomically, so this is safe).
const outbox = setInterval(() => processOutbox().catch((e) => console.error('outbox', e)), 30_000);
tick();
const timer = setInterval(tick, 15 * 60_000);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => { clearInterval(timer); clearInterval(outbox); server.close(async () => { await closeBrowser(); await pool.end(); process.exit(0); }); });
