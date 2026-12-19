/** Creates the first Super Admin. Set ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD. */
import '../server/env';
import { migrate } from '../server/migrate';
import { assertStrong, hashPassword } from '../server/auth';
import { insert, one, pool } from '../server/db';

const { ADMIN_EMAIL: email, ADMIN_NAME: name, ADMIN_PASSWORD: password } = process.env;
if (!email || !name || !password) { console.error('Set ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD.'); process.exit(1); }
assertStrong(password);
await migrate();
if (await one('users', { role: 'super_admin', active: true })) console.error('A Super Admin already exists. Nothing changed.');
else {
  await insert('users', { email: email.toLowerCase(), name, role: 'super_admin', password_hash: await hashPassword(password), must_change_password: true });
  console.log('Super Admin created. The password must be changed at first sign-in.');
}
await pool.end();
