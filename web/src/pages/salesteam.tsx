/**
 * Sales Team Management: salesmen, their customers, live visit progress, review and reassignment.
 * Reads the same database the Salesman Portal writes to. There is no push channel in this system,
 * so the page re-reads the server every 15 seconds while it is visible and shows when it last did.
 */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ActionForm, Badge, Btn, Card, Loading, Page, Table, Tabs, api, day, field, useLoad, useMe, useT, when } from '../ui';
import { CUSTOM_REQ_FIELDS, LEAD_STATUS, MODULES, NEED, PRINTER_FIELDS, ROLES, labelOf, type Field, type Opt } from '../../../shared/core';
import {
  ANDROID_FIELDS, BUSINESS_FIELDS, CONFIRM_FIELDS, CONFIRM_VISIT_FIELDS, DATA_STEPS, GUIDES, INTRO_CHECKS, INTRO_CUSTOMER_FIELDS, INTRO_VISIT_FIELDS, PRINTING_FIELDS,
  PROBLEM_OPTIONS, REVIEW_STATUS, STEP_KEYS, STEP_STATUS, TECH_FIELDS, stepStatus, type StepKey,
} from '../../../shared/salesportal';

const POLL_MS = 15_000;
/** Re-reads data on a timer while the tab is visible. Returns the time of the last refresh. */
function usePoll(reload: () => void, data: unknown) {
  const [at, setAt] = useState(new Date());
  useEffect(() => { setAt(new Date()); }, [data]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return at;
}
const STATUS_TONE: Record<string, string> = { completed: 'good', in_progress: 'warn', needs_attention: 'bad', not_started: '' };
const REVIEW_TONE: Record<string, string> = { approved: 'good', pending: 'warn', rejected: 'bad', correction_requested: 'bad', not_submitted: '' };

function StepDots({ steps }: { steps: any }) {
  const t = useT();
  return <span className="stepdots" aria-label={STEP_KEYS.map((k) => `${t(GUIDES[k].title)}: ${t(labelOf(STEP_STATUS, stepStatus(steps, k)))}`).join('; ')}>
    {STEP_KEYS.map((k) => <i key={k} className={STATUS_TONE[stepStatus(steps, k)]} title={`${t(GUIDES[k].title)}: ${t(labelOf(STEP_STATUS, stepStatus(steps, k)))}`} />)}
  </span>;
}
function Live({ at }: { at: Date }) {
  const t = useT();
  return <span className="muted">{t('Updates every 15 seconds · last', '১৫ সেকেন্ড পর পর আপডেট · শেষ')} {at.toLocaleTimeString('en-GB')}</span>;
}

export function SalesTeam() {
  const t = useT();
  const [tab, setTab] = useState('team');
  return (
    <Page title={t('Sales Team Management', 'Sales Team পরিচালনা')} sub={t('Salesmen work in the Salesman Portal at /sales. Everything here comes from the same database.', 'Salesman-রা /sales-এ Salesman Portal-এ কাজ করেন। এখানের সব তথ্য একই database থেকে।')}
      actions={<a className="button" href="/sales/" target="_blank" rel="noreferrer">{t('Open Salesman Portal', 'Salesman Portal খুলুন')} ↗</a>}>
      <Tabs active={tab} onChange={setTab} tabs={[['team', t('Salesmen', 'Salesman')], ['visits', t('Visits & progress', 'Visit ও অগ্রগতি')], ['customers', t('Customer ownership', 'গ্রাহকের দায়িত্ব')]]} />
      {tab === 'team' ? <Team /> : tab === 'visits' ? <Visits /> : <Ownership />}
    </Page>
  );
}

function Team() {
  const t = useT();
  const { can, me } = useMe();
  const { data, error, reload } = useLoad('/sales-team', { cache: true });
  const at = usePoll(reload, data);
  if (!data) return <Loading error={error} />;
  const s = data.totals;
  const roles: Opt[] = ROLES.filter((r) => ['sales', 'presales'].includes(r[0]));
  return <>
    <div className="stats">
      {([['drafts', t('Visits in progress', 'চলমান visit')], ['awaiting_review', t('Waiting for review', 'Review-র অপেক্ষায়')], ['corrections', t('Sent back for correction', 'সংশোধনের জন্য ফেরত')], ['new_leads', t('New leads', 'নতুন Lead')], ['unassigned', t('Customers without owner', 'দায়িত্বহীন গ্রাহক')]] as const)
        .map(([k, l]) => <div className="stat" key={k}><b>{s[k]}</b><span>{l}</span></div>)}
    </div>
    {can('users.manage') && <Card><ActionForm label={t('Create salesman account', 'Salesman account তৈরি')} name="salesman" fields={[
      field('name', 'Name', 'নাম', 'text', { required: true }), field('email', 'Email (used to sign in)', 'Email (sign in-এ লাগবে)', 'email', { required: true }), field('phone', 'Phone', 'Phone', 'phone'),
      field('role', 'Role', 'Role', 'select', { options: roles, required: true }), field('employee_code', 'Employee code', 'Employee code'),
      field('password', 'Temporary password (10+, letters and numbers). They must change it at first sign-in.', 'অস্থায়ী password (১০+, letter ও সংখ্যা)। প্রথম sign in-এ বদলাতে হবে।', 'text', { required: true }),
    ]} initial={{ role: 'sales' }} submit={async (v) => { await api('/users', { ...v, designation: 'Sales' }); reload(); }} /></Card>}
    <Card title={t('Salesmen', 'Salesman')} actions={<Live at={at} />}>
      <Table rows={data.people} to={(u: any) => `/employees/${u.id}`} empty={t('No salesman accounts yet. Create one above.', 'এখনো কোনো salesman account নেই। উপরে তৈরি করুন।')} columns={[
        { head: t('Name', 'নাম'), cell: (u: any) => <>{u.name}<div className="muted">{t(labelOf(ROLES, u.role))}</div></> },
        { head: t('Status', 'অবস্থা'), cell: (u: any) => <Badge value={u.active ? t('Active', 'সক্রিয়') : t('Deactivated', 'বন্ধ')} tone={u.active ? 'good' : 'bad'} /> },
        { head: t('Customers', 'গ্রাহক'), num: true, cell: (u: any) => <Link to={`/customers?assigned=${u.id}`}>{u.customers}</Link> },
        { head: t('New leads', 'নতুন Lead'), num: true, cell: (u: any) => u.new_leads },
        { head: t('Visits in progress', 'চলমান visit'), num: true, cell: (u: any) => u.drafts },
        { head: t('Submitted', 'জমা'), num: true, cell: (u: any) => u.submitted },
        { head: t('Awaiting review', 'Review বাকি'), num: true, cell: (u: any) => u.awaiting_review ? <Badge value={String(u.awaiting_review)} tone="warn" /> : 0 },
        { head: t('Follow-ups due', 'Follow-up বাকি'), num: true, cell: (u: any) => u.followups_overdue ? <Badge value={`${u.followups_due} (${u.followups_overdue} ${t('late', 'দেরি')})`} tone="bad" /> : u.followups_due },
        { head: t('This month', 'এই মাসে'), cell: (u: any) => `${u.visits_month} ${t('visits', 'visit')} · ${u.followups_done_month} ${t('follow-ups', 'follow-up')} · ${u.approved} ${t('approved', 'অনুমোদিত')}` },
        { head: t('Last activity', 'শেষ কাজ'), cell: (u: any) => when(u.last_activity) },
        { head: '', cell: (u: any) => can('users.manage') && u.id !== me.id && <Btn kind={u.active ? 'danger' : undefined} onClick={async () => { await api(`/users/${u.id}`, { active: !u.active }, 'PATCH'); reload(); }}>{u.active ? t('Deactivate', 'বন্ধ করুন') : t('Activate', 'চালু করুন')}</Btn> },
      ]} />
      <p className="muted">{t('Deactivating signs the person out everywhere. Their customers stay assigned until you reassign them.', 'বন্ধ করলে সব জায়গা থেকে sign out হয়। আপনি অন্য কাউকে না দেওয়া পর্যন্ত গ্রাহকরা তাঁর নামেই থাকেন।')}</p>
    </Card>
  </>;
}

function Visits() {
  const t = useT();
  const [status, setStatus] = useState('active');
  const [user, setUser] = useState('');
  const { data, error, reload } = useLoad(`/sales-team/visits?status=${status}${user ? `&user=${user}` : ''}`, { cache: true });
  const team = useLoad('/sales-team', { cache: true });
  const at = usePoll(reload, data);
  const filters: [string, string][] = [['active', t('In progress + waiting review', 'চলমান + review বাকি')], ['draft', t('In progress', 'চলমান')], ['pending', t('Waiting for review', 'Review-র অপেক্ষায়')], ['correction_requested', t('Correction requested', 'সংশোধন চাওয়া')], ['approved', t('Approved', 'অনুমোদিত')], ['rejected', t('Rejected', 'বাতিল')], ['all', t('All', 'সব')]];
  return <Card actions={<Live at={at} />}>
    <div className="actions" style={{ marginTop: 0 }}>
      <select aria-label={t('Status', 'অবস্থা')} value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 280 }}>{filters.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <select aria-label={t('Salesman', 'Salesman')} value={user} onChange={(e) => setUser(e.target.value)} style={{ maxWidth: 240 }}><option value="">{t('All salesmen', 'সব salesman')}</option>{(team.data?.people ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
    </div>
    {!data ? <Loading error={error} /> : <Table rows={data.rows} to={(v: any) => `/sales-team/visits/${v.id}`} empty={t('No visits match.', 'কোনো visit মেলেনি।')} columns={[
      { head: t('Customer', 'গ্রাহক'), cell: (v: any) => <>{v.restaurant_name}<div className="muted">{v.reference ?? `#${v.id}`} · {v.city}</div></> },
      { head: t('Salesman', 'Salesman'), cell: (v: any) => <>{v.employee_name}{v.assigned_to !== v.employee_id && <div className="muted">{t('Owner now', 'এখন দায়িত্বে')}: {v.owner_name ?? '—'}</div>}</> },
      { head: t('Progress', 'অগ্রগতি'), cell: (v: any) => <div style={{ minWidth: 150 }}><div className="progress"><i style={{ width: `${v.progress.percent}%` }} /></div><small>{v.progress.done}/{v.progress.total} · {v.progress.percent}%</small><br /><StepDots steps={v.steps} /></div> },
      { head: t('Review', 'Review'), cell: (v: any) => <Badge value={v.review_status} options={REVIEW_STATUS} tone={REVIEW_TONE[v.review_status]} /> },
      { head: t('Last change', 'শেষ বদল'), cell: (v: any) => when(v.updated_at) },
    ]} />}
  </Card>;
}

function Ownership() {
  const t = useT();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad(`/customers?page=${page}&search=${encodeURIComponent(search)}`, { cache: true });
  const team = useLoad('/sales-team', { cache: true });
  const owners: Opt[] = (team.data?.people ?? []).filter((u: any) => u.active).map((u: any) => [String(u.id), [u.name, u.name]] as Opt);
  return <Card>
    <input aria-label={t('Search', 'খুঁজুন')} placeholder={t('Search restaurant, owner, phone or city', 'Restaurant, মালিক, phone বা শহর খুঁজুন')} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
    {!data ? <Loading error={error} /> : <>
      <Table rows={data.rows} to={(c: any) => `/customers/${c.id}`} columns={[
        { head: t('Customer', 'গ্রাহক'), cell: (c: any) => <>{c.restaurant_name}<div className="muted">{c.city}</div></> },
        { head: t('Status', 'অবস্থা'), cell: (c: any) => <Badge value={c.status} options={LEAD_STATUS} /> },
        { head: t('Owner', 'দায়িত্বে'), cell: (c: any) => c.assigned_name ?? <Badge value={t('Nobody', 'কেউ নেই')} tone="bad" /> },
        { head: '', cell: (c: any) => <ActionForm label={c.assigned_to ? t('Reassign', 'অন্যকে দিন') : t('Assign', 'দায়িত্ব দিন')} name={`own-${c.id}`} fields={[
          field('user_id', 'New owner', 'নতুন দায়িত্বপ্রাপ্ত', 'select', { options: owners.filter((o) => o[0] !== String(c.assigned_to)), required: true }),
          field('reason', 'Reason (kept in the history)', 'কারণ (ইতিহাসে থাকবে)', 'text', { required: !!c.assigned_to }),
        ]} submit={async (v) => { await api(`/customers/${c.id}/assign`, { ...v, as: 'owner' }); reload(); }}
          note={c.assigned_to ? t('The previous owner loses access; open follow-ups move to the new owner. Visit history is kept.', 'আগের জন আর দেখতে পাবেন না; বাকি follow-up নতুন জনের কাছে যাবে। Visit-এর ইতিহাস থেকে যাবে।') : undefined} /> },
      ]} />
      <div className="actions"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button><span>{page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><button type="button" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>→</button></div>
    </>}
  </Card>;
}

/* ---------- one visit: live progress, answers and review ---------- */
function Answers({ fields, values }: { fields: readonly Field[]; values: Record<string, any> | undefined }) {
  const t = useT();
  const rows = fields.filter((f) => values?.[f.key] !== undefined && values?.[f.key] !== '' && values?.[f.key] !== null);
  if (!rows.length) return <p className="muted">—</p>;
  return <dl className="facts">{rows.map((f) => {
    const v = values![f.key];
    const shown = f.type === 'tri' ? t(labelOf([['yes', ['Yes', 'হ্যাঁ']], ['no', ['No', 'না']], ['not_sure', ['Not sure', 'নিশ্চিত নই']]], v)) : f.options ? t(labelOf(f.options, v)) : String(v);
    return <div key={f.key}><dt>{t(f.label)}</dt><dd className="pre">{shown}</dd></div>;
  })}</dl>;
}
function StepAnswers({ k, v }: { k: StepKey; v: any }) {
  const t = useT();
  const d = v.data ?? {};
  const p = d.portal ?? {};
  const photos = v.photos.filter((x: any) => x.label === k);
  const list = (items: any[], fields: Field[]) => items.map((it, i) => <div key={i} className="module"><b>#{i + 1}</b><Answers fields={fields} values={it} /></div>);
  const body = (() => {
    switch (k) {
      case 'intro': return <><Answers fields={INTRO_CUSTOMER_FIELDS} values={v.customer} /><Answers fields={INTRO_VISIT_FIELDS} values={d.info} /><Answers fields={INTRO_CHECKS} values={p.intro} /></>;
      case 'business': return <Answers fields={BUSINESS_FIELDS} values={d.profile} />;
      case 'problems': return <><p>{PROBLEM_OPTIONS.filter((o) => p.problems?.[o.key] === 'yes').map((o) => t(o.label)).join(', ') || '—'}</p>{p.problems?.other_text && <p>{p.problems.other_text}</p>}{p.problems?.notes && <p className="pre muted">{p.problems.notes}</p>}</>;
      case 'tech': return <Answers fields={TECH_FIELDS} values={d.tech} />;
      case 'modules': return <ul>{Object.entries(d.modules ?? {}).filter(([, m]: any) => m?.need).map(([mk, m]: any) => <li key={mk}>{t(labelOf(MODULES, mk))}: <b>{t(labelOf(NEED, m.need))}</b>{m.priority ? ` · ${m.priority}` : ''}{m.explanation ? ` — ${m.explanation}` : ''}</li>)}</ul>;
      case 'printers': return <><Answers fields={PRINTING_FIELDS} values={d.printing} />{list(d.printers ?? [], PRINTER_FIELDS)}</>;
      case 'android': return <Answers fields={ANDROID_FIELDS} values={d.android} />;
      case 'custom': return <>{list(d.custom ?? [], CUSTOM_REQ_FIELDS)}{p.custom_extra?.none === 'yes' && <p>{t('No additional requirements.', 'আর কোনো চাহিদা নেই।')}</p>}</>;
      case 'confirm': return <><Answers fields={CONFIRM_VISIT_FIELDS} values={d.info} /><Answers fields={CONFIRM_FIELDS} values={p.confirm} /></>;
      default: return v.reference ? <p>{v.reference} · {when(v.submitted_at)}</p> : <p className="muted">—</p>;
    }
  })();
  return <>{body}{photos.length > 0 && <div className="thumbs">{photos.map((x: any) => x.mime?.startsWith('image/') ? <a key={x.id} href={`/api/attachments/${x.id}?inline=1`} target="_blank" rel="noreferrer"><img src={`/api/attachments/${x.id}?inline=1`} alt={x.filename} loading="lazy" /></a> : <a key={x.id} href={`/api/attachments/${x.id}`}>{x.filename}</a>)}</div>}</>;
}

export function SalesVisit() {
  const t = useT();
  const { can } = useMe();
  const { id } = useParams();
  const { data: v, error, reload } = useLoad(`/sp/visits/${id}`);
  const at = usePoll(reload, v);
  if (!v) return <Loading error={error} />;
  const reviewable = v.status === 'submitted' && v.review_status === 'pending' && can('sales.review');
  const review = (action: string) => async (x: Record<string, any>) => {
    await api(`/sales-team/visits/${v.id}/review`, { action, note: x.note, steps: DATA_STEPS.filter((k) => x[`s_${k}`]) });
    reload();
  };
  return (
    <Page title={`${v.customer.restaurant_name} · ${v.reference ?? `#${v.id}`}`} sub={<>{v.employee_name} · {t('started', 'শুরু')} {day(v.created_at)} · <Live at={at} /></>}
      actions={<><Link className="button" to={`/customers/${v.customer.id}`}>{t('Customer record', 'গ্রাহকের record')}</Link><Link className="button" to="/sales-team">← {t('Sales team', 'Sales team')}</Link></>}>
      <Card>
        <div className="cardhead"><h2>{t('Customer Visit Progress', 'Customer Visit-এর অগ্রগতি')}: {v.progress.percent}%</h2><Badge value={v.review_status} options={REVIEW_STATUS} tone={REVIEW_TONE[v.review_status]} /></div>
        <div className="progress" style={{ height: 12 }}><i style={{ width: `${v.progress.percent}%` }} /></div>
        {v.review_note && <div className="alert warn pre">{t('Review note', 'Review নোট')}: {v.review_note}</div>}
        {reviewable && <div className="actions">
          <ActionForm label={t('Approve', 'অনুমোদন')} kind="primary" name="approve" fields={[field('note', 'Comment (optional)', 'মন্তব্য (ঐচ্ছিক)', 'textarea')]} submit={review('approve')} />
          <ActionForm label={t('Request correction', 'সংশোধন চান')} name="correct" note={t('The visit goes back to the salesman as a draft. Tick the steps to fix.', 'Visit খসড়া হয়ে salesman-এর কাছে ফেরত যাবে। কোন ধাপ ঠিক করতে হবে বেছে নিন।')} fields={[
            field('note', 'What must be corrected', 'কী ঠিক করতে হবে', 'textarea', { required: true }), ...DATA_STEPS.map((k) => field(`s_${k}`, GUIDES[k].title[0], GUIDES[k].title[1], 'check'))]} submit={review('request_correction')} />
          <ActionForm label={t('Reject', 'বাতিল')} kind="danger" name="reject" fields={[field('note', 'Reason', 'কারণ', 'textarea', { required: true })]} submit={review('reject')} />
        </div>}
        {v.status === 'draft' && <p className="muted">{t('The salesman is still working on this visit. Steps update here as they are saved.', 'Salesman এখনো এই visit-এ কাজ করছেন। ধাপ save হলেই এখানে দেখা যাবে।')}</p>}
      </Card>
      {STEP_KEYS.map((k, i) => <Card key={k} title={<>{i + 1}. {t(GUIDES[k].title)} <Badge value={stepStatus(v.steps, k)} options={STEP_STATUS} tone={STATUS_TONE[stepStatus(v.steps, k)]} /></>}
        actions={v.steps?.[k]?.updated_at && <span className="muted">{when(v.steps[k].updated_at)}</span>}>
        {v.steps?.[k]?.note && <div className="alert warn pre">{v.steps[k].note}</div>}
        {k !== 'submit' && v.problems[k]?.length > 0 && <p className="muted">{t('Still missing', 'এখনো বাকি')}: {v.problems[k].map((p: any) => t(p.label)).join(', ')}</p>}
        <StepAnswers k={k} v={v} />
      </Card>)}
    </Page>
  );
}

/** Ownership history card used on the customer page. */
export function AssignmentHistory({ customerId }: { customerId: number | string }) {
  const t = useT();
  const { data } = useLoad<any[]>(`/customers/${customerId}/assignments`);
  if (!data?.length) return null;
  return <Card title={t('Ownership history', 'দায়িত্বের ইতিহাস')}>
    <ul className="timeline">{data.map((a) => <li key={a.id}>{a.from_name ? `${a.from_name} → ` : ''}<b>{a.to_name}</b>{a.reason ? ` · ${a.reason}` : ''}<div className="muted">{when(a.created_at)}{a.changed_by_name ? ` · ${t('by', 'করেছেন')} ${a.changed_by_name}` : ''}</div></li>)}</ul>
  </Card>;
}
