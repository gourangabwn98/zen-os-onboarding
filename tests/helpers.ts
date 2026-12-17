import request from 'supertest';
import { createApp } from '../server/app';
import { migrate } from '../server/migrate';
import { hashPassword } from '../server/auth';
import { getDb, insert } from '../server/db';

export const PASSWORD = 'Test-pass-12345';
export const app = createApp();

/** Empties the TEST database. Refuses any database whose name does not end in _test. */
export async function resetDatabase() {
  const db = await getDb();
  if (!db.databaseName.endsWith('_test')) throw new Error(`Refusing to wipe database "${db.databaseName}"`);
  await db.dropDatabase();
  await migrate();
}
export async function makeUser(role: string, tag = '') {
  return insert('users', { email: `${role}${tag}@example.test`, name: `Test ${role}${tag}`, role, password_hash: await hashPassword(PASSWORD), must_change_password: false });
}
export async function session(email: string, password = PASSWORD) {
  const agent = request.agent(app);
  const send = (method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object) => {
    const r = agent[method]('/api' + path).set('x-requested-with', 'ezentix');
    return body === undefined ? r : r.send(body);
  };
  const login = await send('post', '/auth/login', { email, password });
  if (login.status !== 200) throw new Error(`login failed for ${email}: ${login.status}`);
  return {
    agent, id: login.body.id as number,
    get: (p: string) => send('get', p), post: (p: string, b: object = {}) => send('post', p, b), put: (p: string, b: object) => send('put', p, b), patch: (p: string, b: object) => send('patch', p, b),
    upload: (customerId: number, entityType: string, entityId?: number, content = Buffer.from('%PDF-1.4 fictional signed confirmation'), name = 'signed.pdf') =>
      agent.post(`/api/customers/${customerId}/attachments`).set('x-requested-with', 'ezentix').field('entity_type', entityType).field('entity_id', String(entityId ?? customerId)).attach('file', content, name),
  };
}
export type Session = Awaited<ReturnType<typeof session>>;
/** Fails with the response body in the message, so a failure explains itself. */
export function ok<T extends { status: number; body: any }>(r: T): T {
  if (r.status !== 200) throw new Error(`Expected 200, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r;
}
