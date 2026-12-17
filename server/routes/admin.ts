import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { attach, col, count, find, insert, one, tx, update } from '../db';
import { escapeRx } from './crm';
import { AppError, audit, bad, conflict, forbidden, h, idOf, need, notFound, num, optText, pick, text, today } from '../lib';
import { assertStrong, hashPassword, sha } from '../auth';
import { APPROVAL_TYPES, PERMISSIONS, ROLES } from '../../shared/core';

export const admin = Router();
const PUBLIC = 'id, email, name, role, designation, department, phone, employee_code, active, must_change_password, created_at, updated_at';

/** Short list used for assignment drop-downs. No contact details. */
const PUBLIC_FIELDS = Object.fromEntries(PUBLIC.split(', ').map((k) => [k, 1]));
admin.get('/directory', h(async () => find('users', { active: true }, { sort: { name: 1 }, projection: { id: 1, name: 1, role: 1 } })));
admin.get('/users', need('users.manage', 'employees.view'), h(async () => find('users', {}, { sort: { active: -1, name: 1 }, projection: PUBLIC_FIELDS })));

admin.post('/users', need('users.manage'), h(async (req) => {
  const role = pick(req.body.role, ROLES, 'role');
  if (role === 'super_admin' && req.user.role !== 'super_admin') throw forbidden();
  const email = text(req.body.email, 'Email', 'Email', 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Email is not valid.', 'Email সঠিক নয়।');
  assertStrong(req.body.password);
  if (await one('users', { email })) throw conflict('This email is already used.', 'এই email আগেই ব্যবহার হয়েছে।');
  const u = await insert('users', { email, name: text(req.body.name, 'Name', 'নাম', 200), role, password_hash: await hashPassword(req.body.password), designation: optText(req.body.designation), department: optText(req.body.department), phone: optText(req.body.phone, 20), employee_code: optText(req.body.employee_code, 40), created_by: req.user.id });
  await audit(req, 'user.create', 'user', u.id, { email, role });
  return { id: u.id };
}));

admin.patch('/users/:id', need('users.manage'), h(async (req) => tx(async () => {
  const id = idOf(req.params.id);
  const u = await one('users', { id });
  if (!u) throw notFound();
  const b = req.body;
  const role = b.role === undefined ? undefined : pick(b.role, ROLES, 'role');
  if ((u.role === 'super_admin' || role === 'super_admin') && req.user.role !== 'super_admin') throw forbidden();
  const active = b.active === undefined ? undefined : b.active === true;
  if (id === req.user.id && (active === false || (role && role !== u.role))) throw bad('You cannot change your own role or deactivate yourself.', 'নিজের role বদলানো বা নিজেকে বন্ধ করা যাবে না।');
  if (u.role === 'super_admin' && (active === false || (role && role !== 'super_admin'))) {
    const others = await count('users', { role: 'super_admin', active: true, id: { $ne: id } });
    if (!others) throw bad('At least one active Super Admin is required.', 'অন্তত একজন সক্রিয় Super Admin থাকতে হবে।');
  }
  await update('users', id, { role, active, name: b.name === undefined ? undefined : text(b.name, 'Name', 'নাম', 200), designation: b.designation === undefined ? undefined : optText(b.designation),
    department: b.department === undefined ? undefined : optText(b.department), phone: b.phone === undefined ? undefined : optText(b.phone, 20), updated_at: new Date(), updated_by: req.user.id });
  if (active === false || (role && role !== u.role)) await (await col('sessions')).deleteMany({ user_id: id });
  await audit(req, 'user.update', 'user', id, { before: { role: u.role, active: u.active }, after: { role: role ?? u.role, active: active ?? u.active } });
  return { ok: true };
})));

/** One-time reset code, shown once to the administrator. No email is sent. */
admin.post('/users/:id/reset-code', need('users.manage'), h(async (req) => {
  const u = await one('users', { id: idOf(req.params.id), active: true });
  if (!u) throw notFound();
  if (u.role === 'super_admin' && req.user.role !== 'super_admin') throw forbidden();
  const code = randomBytes(24).toString('base64url');
  const pr = await col('password_resets');
  await pr.updateMany({ user_id: u.id, used_at: null }, { $set: { used_at: new Date() } });
  await pr.insertOne({ token_hash: sha(code), user_id: u.id, created_by: req.user.id, expires_at: new Date(Date.now() + 30 * 60_000), used_at: null });
  await audit(req, 'user.reset_code_issued', 'user', u.id);
  return { code, minutes: 30 };
}));

admin.get('/users/:id/profile', h(async (req) => {
  const id = idOf(req.params.id);
  if (id !== req.user.id && !req.user.perms.has('employees.view')) throw forbidden();
  const user = await one('users', { id }, { projection: PUBLIC_FIELDS });
  if (!user) throw notFound();
  const named = (rows: any[]) => attach(rows, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name');
  return {
    user,
    leads: await find('customers', { assigned_to: id }, { sort: { id: -1 }, limit: 100, projection: { id: 1, restaurant_name: 1, status: 1, is_customer: 1 } }),
    visits: await named(await find('visits', { employee_id: id }, { sort: { id: -1 }, limit: 50, projection: { id: 1, customer_id: 1, status: 1, created_at: 1 } })),
    followups: (await named(await find('followups', { assigned_to: id }, { sort: { due_date: 1 }, limit: 200, projection: { id: 1, customer_id: 1, due_date: 1, done_at: 1 } }))).sort((a, b) => (a.done_at ? 1 : 0) - (b.done_at ? 1 : 0)).slice(0, 50),
    tasks: await attach(await find('tasks', { assignee_id: id }, { sort: { id: -1 }, limit: 50, projection: { id: 1, project_id: 1, title: 1, status: 1, due: 1 } }), 'projects', 'project_id', 'code', 'code'),
    projects: await find('projects', { $or: [{ pm_id: id }, { tl_id: id }, { developer_id: id }] }, { sort: { id: -1 }, limit: 50, projection: { id: 1, code: 1, name: 1, stage: 1 } }),
    history: await find('audit_logs', { user_id: id }, { sort: { id: -1 }, limit: 50, projection: { action: 1, entity_type: 1, entity_id: 1, created_at: 1 } }),
  };
}));

admin.get('/roles', need('roles.manage', 'users.manage'), h(async () => {
  const rows = await find('role_permissions');
  const rules = await find('approval_rules', {}, { sort: { type: 1 }, projection: { type: 1, approver_roles: 1, allow_self: 1 } });
  return { permissions: Object.fromEntries(ROLES.map(([r]) => [r, rows.filter((x) => x.role === r).map((x) => x.permission)])), approvals: rules };
}));
admin.put('/roles/:role', need('roles.manage'), h(async (req) => {
  const role = pick(req.params.role, ROLES, 'role');
  if (role === 'super_admin') throw bad('Super Admin always keeps every permission.', 'Super Admin-এর সব অনুমতি সবসময় থাকে।');
  const perms: string[] = Array.isArray(req.body.permissions) ? [...new Set(req.body.permissions as string[])] : [];
  perms.forEach((p) => pick(p, PERMISSIONS, 'permission'));
  if (perms.includes('roles.manage')) throw bad('Only Super Admin can configure roles.', 'শুধু Super Admin role ঠিক করতে পারেন।');
  await tx(async () => {
    const before = (await find('role_permissions', { role })).map((r) => r.permission);
    const rp = await col('role_permissions');
    await rp.deleteMany({ role, permission: { $nin: perms } });
    for (const p of perms) await rp.updateOne({ role, permission: p }, { $setOnInsert: { role, permission: p } }, { upsert: true });
    await audit(req, 'role.permissions', 'role', null, { role, added: perms.filter((p) => !before.includes(p)), removed: before.filter((p: string) => !perms.includes(p)) });
  });
  return { ok: true };
}));
admin.put('/approval-rules/:type', need('roles.manage'), h(async (req) => {
  const type = pick(req.params.type, APPROVAL_TYPES, 'approval type');
  const roles: string[] = Array.isArray(req.body.approver_roles) ? req.body.approver_roles : [];
  if (!roles.length) throw bad('Choose at least one approver role.', 'অন্তত একটি approver role বেছে নিন।');
  roles.forEach((r) => pick(r, ROLES, 'role'));
  await (await col('approval_rules')).updateOne({ type }, { $set: { approver_roles: roles, allow_self: req.body.allow_self === true } });
  await audit(req, 'approval.rule', 'approval_rule', null, { type, roles, allow_self: req.body.allow_self === true });
  return { ok: true };
}));

admin.get('/audit', need('audit.view'), h(async (req) => {
  const page = Math.floor(num(req.query.page ?? 1, 'page', { min: 1, max: 1e6 }));
  const filter: any = {};
  if (req.query.user) filter.user_id = idOf(req.query.user);
  if (req.query.action) filter.action = new RegExp(escapeRx(String(req.query.action).slice(0, 60)), 'i');
  const total = await count('audit_logs', filter);
  const rows = await attach(await find('audit_logs', filter, { sort: { id: -1 }, limit: 50, skip: (page - 1) * 50 }), 'users', 'user_id', 'name', 'user_name');
  return { rows, total, page, pageSize: 50 };
}));
