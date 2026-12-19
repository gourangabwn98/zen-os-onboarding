/**
 * Prepares the MongoDB database: indexes (including the uniqueness rules the SQL schema used to enforce)
 * and default role permissions / approval rules. Safe to run on every start; it never deletes data.
 * The old PostgreSQL migrations are kept in server/migrations/ for reference only.
 */
import { pathToFileURL } from 'node:url';
import { col, count, getDb, pool } from './db';
import { DEFAULT_APPROVERS, DEFAULT_ROLE_PERMS } from '../shared/core';

const WITH_ID = ['users', 'customers', 'activities', 'followups', 'visits', 'requirements', 'printers', 'crds', 'quotations', 'attachments', 'agreements', 'approvals',
  'projects', 'milestones', 'tasks', 'comments', 'change_requests', 'test_cases', 'defects', 'demos', 'acceptances', 'invoices', 'payments', 'tickets', 'feedback',
  'notifications', 'audit_logs', 'customer_assignments', 'customer_accounts', 'customer_invites', 'customer_notifications', 'customer_requirement_versions',
  'customer_approvals', 'ticket_messages', 'comm_events', 'comm_outbox', 'products', 'orders', 'refunds', 'webhook_events'];

export async function migrate() {
  await getDb();
  for (const name of WITH_ID) await (await col(name)).createIndex({ id: 1 }, { unique: true });
  const ix = async (name: string, keys: Record<string, 1 | -1>, opts: Record<string, unknown> = {}) => (await col(name)).createIndex(keys, opts);
  await ix('users', { email: 1 }, { unique: true });
  await ix('sessions', { token_hash: 1 }, { unique: true });
  await ix('sessions', { expires_at: 1 }, { expireAfterSeconds: 0 });
  await ix('sessions', { user_id: 1 });
  await ix('password_resets', { token_hash: 1 }, { unique: true });
  await ix('role_permissions', { role: 1, permission: 1 }, { unique: true });
  await ix('approval_rules', { type: 1 }, { unique: true });
  await ix('customers', { assigned_to: 1 });
  await ix('customers', { phone_norm: 1 });
  await ix('customer_team', { customer_id: 1, user_id: 1 }, { unique: true });
  await ix('customer_team', { user_id: 1 });
  await ix('customer_assignments', { customer_id: 1, id: -1 });
  await ix('activities', { customer_id: 1, id: -1 });
  await ix('followups', { assigned_to: 1, due_date: 1 });
  await ix('followups', { customer_id: 1 });
  await ix('visits', { customer_id: 1, cycle: 1, status: 1 });
  await ix('visits', { employee_id: 1, status: 1 });
  await ix('visits', { reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: 'string' } } });
  await ix('requirements', { customer_id: 1, code: 1 }, { unique: true });
  await ix('printers', { customer_id: 1, active: 1 });
  await ix('crds', { customer_id: 1, version: 1 }, { unique: true });
  await ix('quotations', { number: 1, version: 1 }, { unique: true });
  await ix('quotations', { customer_id: 1 });
  await ix('attachments', { customer_id: 1, entity_type: 1, entity_id: 1 });
  await ix('agreements', { quotation_id: 1 });
  await ix('approvals', { type: 1, entity_type: 1, entity_id: 1 }, { unique: true, partialFilterExpression: { decision: 'pending' } });
  await ix('approvals', { customer_id: 1, decision: 1 });
  await ix('projects', { code: 1 }, { unique: true });
  await ix('projects', { agreement_id: 1 }, { unique: true });
  await ix('projects', { customer_id: 1 });
  await ix('tasks', { project_id: 1 });
  await ix('tasks', { assignee_id: 1 });
  await ix('change_requests', { number: 1 }, { unique: true });
  await ix('test_cases', { project_id: 1 });
  await ix('defects', { project_id: 1 });
  await ix('invoices', { number: 1 }, { unique: true });
  await ix('invoices', { customer_id: 1 });
  await ix('payments', { invoice_id: 1 });
  await ix('tickets', { customer_id: 1 });
  await ix('feedback', { customer_id: 1 });
  await ix('notifications', { user_id: 1, id: -1 });
  await ix('notifications', { user_id: 1, dedupe: 1 }, { unique: true, partialFilterExpression: { dedupe: { $type: 'string' } } });
  await ix('audit_logs', { user_id: 1, id: -1 });
  await ix('audit_logs', { action: 1 });

  // Performance: fields that dashboards, reports, the Salesman Portal and lists filter or sort on.
  // createIndex is a no-op when the index already exists; nothing here changes data.
  await ix('customers', { assigned_to: 1, updated_at: -1 });
  await ix('customers', { created_by: 1, created_at: -1 });
  await ix('customers', { status: 1 });
  await ix('customers', { is_customer: 1, status: 1 });
  await ix('customers', { created_at: -1 });
  await ix('customers', { assigned_to: 1, converted_at: -1 });
  await ix('activities', { user_id: 1, id: -1 });
  await ix('activities', { user_id: 1, created_at: -1 });
  await ix('activities', { customer_id: 1, type: 1 });
  await ix('followups', { done_by: 1, done_at: -1 });
  await ix('followups', { customer_id: 1, done_at: 1, due_date: 1 });
  await ix('followups', { assigned_to: 1, done_at: 1, due_date: 1 });
  await ix('visits', { employee_id: 1, submitted_at: -1 });
  await ix('visits', { status: 1, submitted_at: -1 });
  await ix('visits', { review_status: 1 });
  await ix('visits', { updated_at: -1 });
  await ix('requirements', { visit_id: 1 });
  await ix('requirements', { created_by: 1, created_at: -1 });
  await ix('quotations', { sent_at: -1 });
  await ix('quotations', { created_by: 1, accepted_at: -1 });
  await ix('projects', { stage: 1 });
  await ix('projects', { delivered_at: -1 });
  await ix('tickets', { status: 1 });
  await ix('tickets', { created_at: -1 });
  await ix('change_requests', { status: 1 });
  await ix('change_requests', { created_at: -1 });
  await ix('approvals', { decision: 1 });
  await ix('payments', { customer_id: 1 });
  await ix('payments', { paid_on: 1 });
  await ix('invoices', { status: 1, due_date: 1 });
  await ix('tasks', { assignee_id: 1, completed_at: -1 });
  await ix('feedback', { recorded_by: 1, created_at: -1 });
  await ix('notifications', { user_id: 1, read_at: 1 });
  await ix('milestones', { project_id: 1 });

  // Customer Portal and communication
  await ix('customer_accounts', { email: 1 }, { unique: true });
  await ix('customer_accounts', { customer_id: 1 });
  await ix('customer_invites', { token_hash: 1 }, { unique: true });
  await ix('customer_invites', { customer_id: 1, used_at: 1 });
  await ix('customer_sessions', { token_hash: 1 }, { unique: true });
  await ix('customer_sessions', { expires_at: 1 }, { expireAfterSeconds: 0 });
  await ix('customer_sessions', { account_id: 1 });
  await ix('customer_requirements', { customer_id: 1 }, { unique: true });
  await ix('customer_requirement_versions', { customer_id: 1, version: 1 }, { unique: true });
  await ix('customer_approvals', { customer_id: 1, entity_type: 1, entity_id: 1 }, { unique: true });
  await ix('customer_notifications', { account_id: 1, id: -1 });
  await ix('ticket_messages', { ticket_id: 1, id: 1 });
  await ix('attachments', { customer_id: 1, visibility: 1 });
  await ix('comm_events', { key: 1 }, { unique: true });
  await ix('comm_outbox', { event_key: 1, channel: 1, to: 1 }, { unique: true });
  await ix('comm_outbox', { status: 1, next_attempt_at: 1 });
  await ix('comm_outbox', { customer_id: 1, id: -1 });
  await ix('comm_outbox', { provider_id: 1 });
  await ix('comm_prefs', { customer_id: 1 }, { unique: true });
  await ix('comm_templates', { event: 1 }, { unique: true });
  await ix('comm_rules', { event: 1 }, { unique: true });

  // Online payments. These unique indexes are what makes repeated webhooks, retries and double clicks harmless.
  const str = (f: string) => ({ unique: true, partialFilterExpression: { [f]: { $type: 'string' } } });
  const num = (f: string) => ({ unique: true, partialFilterExpression: { [f]: { $type: 'number' } } });
  await ix('products', { active: 1, deleted_at: 1 });
  await ix('orders', { merchant_order_id: 1 }, { unique: true });
  await ix('orders', { number: 1 }, { unique: true });
  await ix('orders', { access_token: 1 }, { unique: true });
  await ix('orders', { idempotency_key: 1 }, str('idempotency_key'));
  await ix('orders', { open_key: 1 }, str('open_key')); // one open payment per invoice
  await ix('orders', { next_check_at: 1 });
  await ix('orders', { status: 1, created_at: -1 });
  await ix('orders', { customer_id: 1, id: -1 });
  await ix('orders', { 'buyer.email': 1 });
  await ix('payments', { order_id: 1 }, num('order_id'));
  await ix('payments', { refund_id: 1 }, num('refund_id'));
  await ix('customers', { source_order_id: 1 }, num('source_order_id'));
  await ix('refunds', { merchant_refund_id: 1 }, { unique: true });
  await ix('refunds', { idempotency_key: 1 }, str('idempotency_key'));
  await ix('refunds', { order_id: 1 });
  await ix('refunds', { state: 1, next_check_at: 1 });
  await ix('webhook_events', { provider: 1, dedupe: 1 }, { unique: true });
  await ix('webhook_events', { received_at: 1 }, { expireAfterSeconds: 180 * 86400 });
  await ix('provider_checks', { provider: 1 }, { unique: true });
  await ix('app_settings', { key: 1 }, { unique: true });
  await ix('comm_outbox', { order_id: 1 });
  await ix('wa_receipts', { provider_id: 1 });
  await ix('wa_receipts', { at: 1 }, { expireAfterSeconds: 7 * 86400 });

  // Defaults are inserted once; later edits made by management are kept.
  if (!(await count('role_permissions'))) {
    const rp = await col('role_permissions');
    for (const [role, perms] of Object.entries(DEFAULT_ROLE_PERMS)) for (const permission of perms) await rp.updateOne({ role, permission }, { $setOnInsert: { role, permission } }, { upsert: true });
  }
  // Super Admin always holds every permission, including ones added in later versions.
  const rpAll = await col('role_permissions');
  for (const permission of DEFAULT_ROLE_PERMS.super_admin) await rpAll.updateOne({ role: 'super_admin', permission }, { $setOnInsert: { role: 'super_admin', permission } }, { upsert: true });
  // One-time grants of permissions introduced after first install (recorded so management changes are kept).
  const meta = await col('meta');
  for (const [key, role, permission] of [['grant:admin:comms.manage', 'admin', 'comms.manage'], ['grant:admin:sales.review', 'admin', 'sales.review'], ['grant:pm:sales.review', 'pm', 'sales.review'],
    ['grant:admin:payments.view', 'admin', 'payments.view'], ['grant:admin:products.manage', 'admin', 'products.manage'], ['grant:finance:payments.view', 'finance', 'payments.view'],
    ['grant:finance:payments.manage', 'finance', 'payments.manage'], ['grant:finance:products.manage', 'finance', 'products.manage']] as const) {
    if (await meta.findOne({ _id: key } as any)) continue;
    await rpAll.updateOne({ role, permission }, { $setOnInsert: { role, permission } }, { upsert: true });
    await meta.insertOne({ _id: key, at: new Date() } as any);
  }
  const ar = await col('approval_rules');
  for (const [type, roles] of Object.entries(DEFAULT_APPROVERS))
    await ar.updateOne({ type }, { $setOnInsert: { type, approver_roles: roles, allow_self: false } }, { upsert: true });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) migrate().then(() => { console.log('MongoDB indexes and defaults ready'); return pool.end(); });
