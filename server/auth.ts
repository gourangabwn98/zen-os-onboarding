import { Router, type Request, type RequestHandler, type Response } from 'express';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { col, find, one, updateWhere } from './db';
import { config } from './config';
import { AppError, audit, bad, h, notify, usersWithRole, type User } from './lib';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scryptAsync(pw, salt, 64)).toString('base64')}`;
}
export async function verifyPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64');
  return timingSafeEqual(await scryptAsync(pw, Buffer.from(salt, 'base64'), expected.length), expected);
}
export function assertStrong(pw: unknown): asserts pw is string {
  if (typeof pw !== 'string' || pw.length < 10 || pw.length > 200 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw))
    throw bad('Password needs at least 10 characters with letters and numbers.', 'Password-এ অন্তত ১০টি অক্ষর, সঙ্গে letter ও সংখ্যা লাগবে।');
}
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const COOKIE = 'ezx_session';
export const tokenOf = (req: Request, name = COOKIE) => req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(name + '='))?.slice(name.length + 1);
export const setCookie = (res: Response, name: string, value: string, maxAge: number) =>
  res.append('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.secureCookie ? '; Secure' : ''}`);
const cookie = (res: Response, value: string, maxAge: number) => setCookie(res, COOKIE, value, maxAge);

export async function loadUser(userId: number): Promise<User | undefined> {
  const u = await one('users', { id: userId }, { projection: { id: 1, email: 1, name: 1, role: 1, active: 1, must_change_password: 1, language: 1, onboarded_at: 1 } });
  if (!u) return;
  const perms = (await find('role_permissions', { role: u.role })).map((r) => r.permission);
  return { ...u, perms: new Set<string>(perms) };
}

/** Employee session. Customer Portal requests use their own cookie and never reach employee routes. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const token = tokenOf(req);
    const s = token && (await one('sessions', { token_hash: sha(token), expires_at: { $gt: new Date() } }));
    const user = s ? await loadUser(s.user_id) : undefined;
    if (!user?.active) return next(new AppError(401, 'unauthenticated', ['Please sign in.', 'অনুগ্রহ করে sign in করুন।']));
    req.user = user;
    if (user.must_change_password && !['/auth/me', '/auth/change-password', '/auth/logout'].includes(req.path))
      return next(new AppError(403, 'password_change_required', ['Change your temporary password first.', 'আগে অস্থায়ী password বদলান।']));
    next();
  } catch (e) { next(e); }
};

/* Failed sign-ins: 8 per email+address in 15 minutes. In memory, so per server instance. */
const failures = new Map<string, { n: number; until: number }>();
export function throttle(key: string) {
  const f = failures.get(key);
  if (f && f.until > Date.now() && f.n >= 8) throw new AppError(429, 'too_many', ['Too many attempts. Try again in 15 minutes.', 'অনেকবার চেষ্টা হয়েছে। ১৫ মিনিট পরে চেষ্টা করুন।']);
}
export function failed(key: string) {
  const f = failures.get(key);
  if (!f || f.until < Date.now()) failures.set(key, { n: 1, until: Date.now() + 15 * 60_000 });
  else f.n++;
}
export const clearFailures = (key: string) => failures.delete(key);
export const DUMMY = await hashPassword(randomBytes(24).toString('hex'));
export const me = (u: User) => ({ id: u.id, email: u.email, name: u.name, role: u.role, must_change_password: u.must_change_password, language: u.language ?? 'en', onboarded_at: u.onboarded_at ?? null, permissions: [...u.perms] });

export const publicAuth = Router();
publicAuth.post('/auth/login', h(async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '').slice(0, 200);
  const key = `${req.ip}|${email}`;
  throttle(key);
  const u = await one('users', { email });
  const ok = await verifyPassword(password, u?.password_hash ?? DUMMY);
  if (!u || !ok || !u.active) {
    failed(key);
    await audit(req, 'auth.login_failed', 'user', u?.id ?? null);
    throw new AppError(401, 'bad_login', ['Email or password is not correct.', 'Email বা password সঠিক নয়।']);
  }
  clearFailures(key);
  const token = randomBytes(32).toString('base64url');
  await (await col('sessions')).insertOne({ token_hash: sha(token), user_id: u.id, created_at: new Date(), expires_at: new Date(Date.now() + config.sessionHours * 3600_000), ip: req.ip, user_agent: String(req.headers['user-agent'] ?? '').slice(0, 300) });
  cookie(res, token, config.sessionHours * 3600);
  req.user = (await loadUser(u.id))!;
  await audit(req, 'auth.login', 'user', u.id);
  return me(req.user);
}));

publicAuth.post('/auth/forgot', h(async (req) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  throttle(`forgot|${req.ip}`); failed(`forgot|${req.ip}`);
  const u = await one('users', { email, active: true });
  if (u) await notify(await usersWithRole('super_admin', 'admin'), 'password_reset', [`${u.name} asked for a password reset`, `${u.name} password reset চেয়েছেন`], '/employees', `reset-${u.id}-${new Date().toISOString().slice(0, 13)}`);
  return { ok: true }; // never reveals whether the email exists
}));

publicAuth.post('/auth/reset', h(async (req) => {
  assertStrong(req.body?.password);
  const hash = await hashPassword(req.body.password);
  // Atomic: the code is marked used in the same operation that checks it is still unused.
  const r = await updateWhere('password_resets', { token_hash: sha(String(req.body?.token ?? '')), used_at: null, expires_at: { $gt: new Date() } }, { used_at: new Date() });
  if (!r) throw bad('This reset code is not valid or has expired.', 'এই reset code সঠিক নয় বা মেয়াদ শেষ।');
  await (await col('users')).updateOne({ id: r.user_id }, { $set: { password_hash: hash, must_change_password: false, updated_at: new Date() } });
  await (await col('sessions')).deleteMany({ user_id: r.user_id });
  await audit(req, 'auth.password_reset', 'user', r.user_id);
  return { ok: true };
}));

export const privateAuth = Router();
privateAuth.get('/auth/me', h(async (req) => me(req.user)));
privateAuth.post('/auth/logout', h(async (req, res) => {
  await (await col('sessions')).deleteOne({ token_hash: sha(tokenOf(req) ?? '') });
  cookie(res, '', 0);
  await audit(req, 'auth.logout', 'user', req.user.id);
  return { ok: true };
}));
privateAuth.post('/auth/change-password', h(async (req) => {
  assertStrong(req.body?.password);
  const u = await one('users', { id: req.user.id });
  if (!(await verifyPassword(String(req.body?.current ?? ''), u!.password_hash))) throw bad('Current password is not correct.', 'এখনকার password সঠিক নয়।');
  if (req.body.current === req.body.password) throw bad('Choose a new password.', 'নতুন password দিন।');
  await (await col('users')).updateOne({ id: req.user.id }, { $set: { password_hash: await hashPassword(req.body.password), must_change_password: false, updated_at: new Date() } });
  await (await col('sessions')).deleteMany({ user_id: req.user.id, token_hash: { $ne: sha(tokenOf(req) ?? '') } });
  await audit(req, 'auth.password_changed', 'user', req.user.id);
  return { ok: true };
}));
