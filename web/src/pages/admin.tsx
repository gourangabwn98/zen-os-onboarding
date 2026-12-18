/** Employees, roles, approval rules and the audit log. */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ActionForm, Badge, Btn, Card, Facts, Loading, Page, Table, api, day, field, useLoad, useMe, useT, when } from '../ui';
import { APPROVAL_TYPES, LEAD_STATUS, PERMISSIONS, PROJECT_STAGES, ROLES, TASK_STATUS, labelOf } from '../../../shared/core';

export function Employees() {
  const t = useT();
  const { can, me } = useMe();
  const { data, error, reload } = useLoad<any[]>('/users', { cache: true });
  const [code, setCode] = useState<{ name: string; code: string } | null>(null);
  const roles = ROLES.filter((r) => me.role === 'super_admin' || r[0] !== 'super_admin');
  const profile = [field('name', 'Name', 'নাম', 'text', { required: true }), field('role', 'Role', 'Role', 'select', { options: roles, required: true }), field('designation', 'Designation', 'পদ'), field('department', 'Department', 'বিভাগ'), field('phone', 'Phone', 'Phone', 'phone')];
  return (
    <Page title={t('Employees', 'কর্মী')}>
      {code && <div className="alert warn" role="status">{t(`Reset code for ${code.name} (shown once, valid 30 minutes). Give it to them privately:`, `${code.name}-এর reset code (একবারই দেখা যাবে, ৩০ মিনিট চলবে)। ব্যক্তিগতভাবে দিন:`)} <code style={{ userSelect: 'all' }}>{code.code}</code> <button type="button" onClick={() => setCode(null)}>{t('Hide', 'লুকান')}</button></div>}
      {can('users.manage') && <Card><ActionForm label={t('Add employee', 'কর্মী যোগ করুন')} name="user" fields={[field('email', 'Email', 'Email', 'email', { required: true }), ...profile, field('employee_code', 'Employee code', 'Employee code'), field('password', 'Temporary password (10+, letters and numbers)', 'অস্থায়ী password (১০+, letter ও সংখ্যা)', 'text', { required: true })]} submit={async (v) => { await api('/users', v); reload(); }} /></Card>}
      <Card>{!data ? <Loading error={error} /> : <Table rows={data} to={(u) => `/employees/${u.id}`} columns={[
        { head: t('Name', 'নাম'), cell: (u) => u.name }, { head: 'Role', cell: (u) => t(labelOf(ROLES, u.role)) }, { head: t('Designation', 'পদ'), cell: (u) => u.designation }, { head: t('Status', 'অবস্থা'), cell: (u) => <Badge value={u.active ? t('Active', 'সক্রিয়') : t('Deactivated', 'বন্ধ')} tone={u.active ? 'good' : 'bad'} /> },
        { head: '', cell: (u) => can('users.manage') && <div className="actions">
          <ActionForm label={t('Edit', 'বদলান')} fields={profile} initial={{ name: u.name, role: u.role, designation: u.designation ?? '', department: u.department ?? '', phone: u.phone ?? '' }} submit={async (v) => { await api(`/users/${u.id}`, v, 'PATCH'); reload(); }} />
          {u.id !== me.id && <Btn kind={u.active ? 'danger' : undefined} onClick={async () => { await api(`/users/${u.id}`, { active: !u.active }, 'PATCH'); reload(); }}>{u.active ? t('Deactivate', 'বন্ধ করুন') : t('Activate', 'চালু করুন')}</Btn>}
          {u.active && <Btn onClick={async () => setCode({ name: u.name, code: (await api(`/users/${u.id}/reset-code`, {})).code })}>{t('Reset code', 'Reset code')}</Btn>}
        </div> },
      ]} />}</Card>
    </Page>
  );
}

export function Employee() {
  const t = useT();
  const { id } = useParams();
  const { data: d, error } = useLoad(`/users/${id}/profile`);
  if (!d) return <Loading error={error} />;
  const u = d.user;
  return (
    <Page title={u.name} sub={`${t(labelOf(ROLES, u.role))}${u.designation ? ' · ' + u.designation : ''}`}>
      <Card><Facts items={[['Email', u.email], [t('Phone', 'Phone'), u.phone], [t('Department', 'বিভাগ'), u.department], [t('Employee code', 'Employee code'), u.employee_code], [t('Joined the system', 'System-এ যোগ'), day(u.created_at)]]} />
        <p className="muted">{t('Attendance is not connected.', 'Attendance যুক্ত নেই।')}</p></Card>
      <div className="cols">
        <Card title={t('Assigned leads and customers', 'দায়িত্বের Lead ও গ্রাহক')}><Table rows={d.leads} to={(x: any) => `/customers/${x.id}`} columns={[{ head: t('Name', 'নাম'), cell: (x: any) => x.restaurant_name }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <Badge value={x.status} options={LEAD_STATUS} /> }]} /></Card>
        <Card title={t('Field visits', 'Field visit')}><Table rows={d.visits} to={(x: any) => `/visits/${x.id}`} columns={[{ head: t('Name', 'নাম'), cell: (x: any) => x.restaurant_name }, { head: t('Date', 'তারিখ'), cell: (x: any) => day(x.created_at) }]} /></Card>
        <Card title={t('Follow-ups', 'Follow-up')}><Table rows={d.followups} to={(x: any) => `/customers/${x.customer_id}`} columns={[{ head: t('Name', 'নাম'), cell: (x: any) => x.restaurant_name }, { head: t('Due', 'তারিখ'), cell: (x: any) => day(x.due_date) }, { head: t('Done', 'শেষ'), cell: (x: any) => (x.done_at ? '✓' : '—') }]} /></Card>
        <Card title={t('Tasks', 'Task')}><Table rows={d.tasks} to={(x: any) => `/projects/${x.project_id}`} columns={[{ head: t('Task', 'Task'), cell: (x: any) => `${x.code} · ${x.title}` }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <Badge value={x.status} options={TASK_STATUS} /> }]} /></Card>
        <Card title={t('Projects', 'Project')}><Table rows={d.projects} to={(x: any) => `/projects/${x.id}`} columns={[{ head: 'Code', cell: (x: any) => x.code }, { head: t('Stage', 'ধাপ'), cell: (x: any) => <Badge value={x.stage} options={PROJECT_STAGES} /> }]} /></Card>
        <Card title={t('Recent activity', 'সাম্প্রতিক কাজ')}><ul className="timeline">{d.history.map((h: any, i: number) => <li key={i}>{h.action}<div className="muted">{when(h.created_at)}</div></li>)}</ul></Card>
      </div>
      <p><Link to="/reports">{t('Performance report', 'Performance report')} →</Link></p>
    </Page>
  );
}

export function Roles() {
  const t = useT();
  const { data: d, error, reload } = useLoad('/roles');
  const [role, setRole] = useState('sales');
  if (!d) return <Loading error={error} />;
  const perms: string[] = d.permissions[role];
  return (
    <Page title={t('Roles and approvals', 'Role ও অনুমোদন')} sub={t('Changes apply immediately and are written to the audit log.', 'বদল সঙ্গে সঙ্গে কার্যকর হয় এবং audit log-এ লেখা থাকে।')}>
      <Card title={t('Permissions', 'অনুমতি')}>
        <select aria-label="Role" data-testid="role-select" value={role} onChange={(e) => setRole(e.target.value)} style={{ maxWidth: 340 }}>{ROLES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        <div className="grid">{PERMISSIONS.map(([k, l]) => <div className="field check" key={k}><label htmlFor={`perm-${k}`}>{t(l)}</label><input id={`perm-${k}`} type="checkbox" checked={perms.includes(k)} disabled={role === 'super_admin' || k === 'roles.manage'} onChange={async (e) => { await api(`/roles/${role}`, { permissions: e.target.checked ? [...perms, k] : perms.filter((x) => x !== k) }, 'PUT'); reload(); }} /></div>)}</div>
      </Card>
      <Card title={t('Who may approve', 'কে অনুমোদন দিতে পারেন')}>
        <div className="alert warn">{t('These are starting defaults, not a management decision. Management should confirm them. Super Admin can always decide, except their own request.', 'এগুলো শুরুর default, management-এর সিদ্ধান্ত নয়। Management নিশ্চিত করবেন। Super Admin সবসময় সিদ্ধান্ত দিতে পারেন, নিজের অনুরোধ ছাড়া।')}</div>
        <Table rows={d.approvals.map((a: any) => ({ ...a, id: a.type }))} columns={[
          { head: t('Approval', 'অনুমোদন'), cell: (a: any) => t(labelOf(APPROVAL_TYPES, a.type)) }, { head: t('Approver roles', 'অনুমোদনকারী'), cell: (a: any) => a.approver_roles.map((r: string) => t(labelOf(ROLES, r))).join(', ') }, { head: t('Own request?', 'নিজের অনুরোধ?'), cell: (a: any) => (a.allow_self ? t('Allowed', 'চলবে') : t('No', 'না')) },
          { head: '', cell: (a: any) => <ActionForm label={t('Change', 'বদলান')} fields={[...ROLES.map(([k, l]) => field(`r_${k}`, l[0], l[1], 'check')), field('allow_self', 'Allow approving own request', 'নিজের অনুরোধ অনুমোদন চলবে', 'check')]} initial={{ ...Object.fromEntries(a.approver_roles.map((r: string) => [`r_${r}`, true])), allow_self: a.allow_self }} submit={async (v) => { await api(`/approval-rules/${a.type}`, { approver_roles: ROLES.map((r) => r[0]).filter((r) => v[`r_${r}`]), allow_self: !!v.allow_self }, 'PUT'); reload(); }} /> },
        ]} />
      </Card>
    </Page>
  );
}

export function AuditLog() {
  const t = useT();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const { data, error } = useLoad(`/audit?page=${page}&action=${encodeURIComponent(action)}`, { cache: true });
  return (
    <Page title={t('Audit log', 'Audit log')} sub={t('Entries cannot be changed or deleted.', 'Entry বদলানো বা মোছা যায় না।')}>
      <Card>
        <input aria-label={t('Filter by action', 'কাজ দিয়ে খুঁজুন')} placeholder={t('Filter by action, e.g. approval', 'কাজ দিয়ে খুঁজুন, যেমন approval')} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} />
        {!data ? <Loading error={error} /> : <>
          <Table rows={data.rows} columns={[{ head: t('When', 'কখন'), cell: (r: any) => when(r.created_at) }, { head: t('Who', 'কে'), cell: (r: any) => r.user_name }, { head: t('Action', 'কাজ'), cell: (r: any) => r.action }, { head: 'Record', cell: (r: any) => r.entity_type && `${r.entity_type} ${r.entity_id ?? ''}` }, { head: t('Detail', 'বিবরণ'), cell: (r: any) => r.detail && <details><summary>…</summary><pre style={{ whiteSpace: 'pre-wrap', maxWidth: 420 }}>{JSON.stringify(r.detail, null, 1)}</pre></details> }]} />
          <div className="actions"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button><span>{page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><button type="button" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>→</button></div>
        </>}
      </Card>
    </Page>
  );
}
