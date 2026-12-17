import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CUSTOMER_FIELDS, LEAD_STATUS, type L } from '../../../shared/core';
import { REVIEW_STATUS } from '../../../shared/salesportal';
import { api, ApiError, useLoad } from '../api';
import { useT } from '../i18n';
import { Badge, ErrorBox, Fields, Loading, Progress, Section, day, useAction, useMe, when, type Errors } from '../ui';

const statusTone = (s: string) => (s === 'won' ? 'good' : s === 'lost' ? 'bad' : s === 'new' ? 'warn' : '');

/** Starts a visit (or reopens this salesperson's draft) and opens it. */
function useStartVisit() {
  const nav = useNavigate();
  const action = useAction();
  return { ...action, start: (customerId: number) => action.run(async () => nav(`/visits/${(await api(`/customers/${customerId}/visits`, {})).id}`)) };
}

export function Customers() {
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') ?? 'all';
  const [search, setSearch] = useState('');
  const { data, error, reload } = useLoad<any[]>(`/sp/customers?kind=${kind}&search=${encodeURIComponent(search)}`);
  const visit = useStartVisit();
  const tabs: [string, string][] = [['all', t('nav.all')], ['customer', t('nav.myCustomers')], ['lead', t('nav.myLeads')]];
  return (
    <>
      <h1>{kind === 'lead' ? t('nav.myLeads') : t('nav.myCustomers')}</h1>
      <div className="tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={kind === k} onClick={() => setParams(k === 'all' ? {} : { kind: k })}>{l}</button>)}</div>
      <input type="search" className="search" placeholder={t('cust.search')} aria-label={t('cust.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      <Link to="/customers/new" className="button block">＋ {t('cust.add')}</Link>
      <ErrorBox error={visit.error} />
      {!data ? <Loading error={error} onRetry={reload} /> : !data.length ? <p className="muted center">{t('cust.none')}</p> : <ul className="cards">
        {data.map((c) => <CustomerCard key={c.id} c={c} onVisit={() => visit.start(c.id)} busy={visit.busy} />)}
      </ul>}
    </>
  );
}

function CustomerCard({ c, onVisit, busy }: { c: any; onVisit(): void; busy: boolean }) {
  const { t } = useT();
  return (
    <li className="card ccard">
      <Link to={`/customers/${c.id}`} className="ctitle"><b>{c.restaurant_name}</b><Badge value={c.status} options={LEAD_STATUS} tone={statusTone(c.status)} /></Link>
      <p className="muted">{[c.owner_name, c.city].filter(Boolean).join(' · ')}</p>
      <p className="muted small">{c.last_visit ? `${t('cust.lastVisit')}: ${day(c.last_visit)}` : ''}{c.followup_date ? ` · ${t('cust.followup')}: ${day(c.followup_date)}` : ''}</p>
      {c.draft && <div className="row"><Progress percent={c.draft.progress.percent} /><span className="small">{c.draft.progress.percent}%</span></div>}
      <div className="actions">
        {c.phone && <a className="button" href={`tel:${c.phone}`}>📞 {t('cust.call')}</a>}
        <button type="button" className="primary" disabled={busy} onClick={onVisit}>{c.draft ? t('cust.continueVisit') : t('cust.startVisit')}</button>
      </div>
    </li>
  );
}

const NEW_KEYS = ['restaurant_name', 'business_name', 'owner_name', 'contact_person', 'phone', 'email', 'city', 'address', 'business_type', 'lead_source', 'followup_date', 'notes'];
const NEW_FIELDS = NEW_KEYS.map((k) => CUSTOMER_FIELDS.find((f) => f.key === k)!);

export function NewCustomer() {
  const { t, tl } = useT();
  const nav = useNavigate();
  const [v, set] = useState<Record<string, any>>({ lead_source: 'field' });
  const [dups, setDups] = useState<any[] | null>(null);
  const { busy, error, run } = useAction();
  const save = (confirm = false) => run(async () => {
    try {
      const body = { ...v, business_name: v.business_name || v.restaurant_name, confirm_duplicate: confirm };
      const r = await api('/customers', body);
      nav(`/customers/${r.id}`, { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.details?.duplicates) { setDups(e.details.duplicates); return; }
      throw e;
    }
  });
  const errors: Errors = error?.details ?? {};
  return (
    <>
      <Link to="/customers" className="back">← {t('common.back')}</Link>
      <h1>{t('cust.add')}</h1>
      <Section>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
          <Fields prefix="new" fields={NEW_FIELDS.map((f) => (f.key === 'business_name' ? { ...f, required: false } : f))} values={v} errors={errors} onChange={(k, x) => set((s) => ({ ...s, [k]: x }))} />
          <ErrorBox error={error} />
          {dups && <div className="alert warn"><b>{t('cust.dupTitle')}</b>{dups.map((d) => <p key={d.id}>{d.restaurant_name} · {d.city} · {d.assigned_name ?? '—'}</p>)}<button type="button" onClick={() => save(true)}>{t('cust.dupAdd')}</button></div>}
          <button type="submit" className="primary big block" disabled={busy}>{t('common.save')}</button>
        </form>
      </Section>
      <p className="muted small">{tl(['Fields marked * are required.', '* চিহ্নিত ঘর পূরণ করতে হবে।'] as L)}</p>
    </>
  );
}

export function PickCustomer() {
  const { t } = useT();
  const [search, setSearch] = useState('');
  const { data, error, reload } = useLoad<any[]>(`/sp/customers?search=${encodeURIComponent(search)}`);
  const visit = useStartVisit();
  return (
    <>
      <h1>{t('nav.new')}</h1>
      <p className="muted">{t('cust.pick')}</p>
      <input type="search" className="search" placeholder={t('cust.search')} aria-label={t('cust.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      <Link to="/customers/new" className="button block">＋ {t('cust.newInstead')}</Link>
      <ErrorBox error={visit.error} />
      {!data ? <Loading error={error} onRetry={reload} /> : <ul className="list">
        {data.map((c) => <li key={c.id} className="item"><button type="button" className="pick" disabled={visit.busy} onClick={() => visit.start(c.id)}><b>{c.restaurant_name}</b><span className="muted">{c.city}{c.draft ? ` · ${c.draft.progress.percent}%` : ''}</span></button></li>)}
      </ul>}
    </>
  );
}

export function CustomerDetail() {
  const { t, tl } = useT();
  const me = useMe();
  const { id } = useParams();
  const { data: d, error, reload } = useLoad(`/sp/customers/${id}`);
  const visit = useStartVisit();
  const [fu, setFu] = useState({ due_date: '', note: '' });
  const fuAction = useAction();
  if (!d) return <><Link to="/customers" className="back">← {t('common.back')}</Link>{error?.status === 404 ? <p className="muted">{t('common.notFound')}</p> : <Loading error={error} onRetry={reload} />}</>;
  const c = d.customer;
  const mine = c.assigned_to === me.id;
  const draft = d.visits.find((v: any) => v.status === 'draft' && v.employee_id === me.id);
  return (
    <>
      <Link to="/customers" className="back">← {t('common.back')}</Link>
      <h1>{c.restaurant_name}</h1>
      <p><Badge value={c.status} options={LEAD_STATUS} tone={statusTone(c.status)} /> {c.is_customer && <Badge value="customer" tone="good" options={[['customer', ['Customer', 'গ্রাহক']]]} />}</p>
      {!mine && <div className="alert warn">{t('cust.readonly')}</div>}
      <div className="actions">
        {c.phone && <a className="button" href={`tel:${c.phone}`}>📞 {t('cust.call')}</a>}
        {mine && <button type="button" className="primary" disabled={visit.busy} onClick={() => visit.start(c.id)}>{draft ? t('cust.continueVisit') : t('cust.startVisit')}</button>}
      </div>
      <ErrorBox error={visit.error} />
      <Section title={t('cust.details')}>
        <dl className="facts">
          {(['owner_name', 'contact_person', 'phone', 'email', 'address', 'city', 'business_type', 'outlets'] as const).map((k) => c[k] ? <div key={k}><dt>{tl(CUSTOMER_FIELDS.find((f) => f.key === k)!.label)}</dt><dd>{String(c[k])}</dd></div> : null)}
          {c.maps_url && <div><dt>Map</dt><dd><a href={c.maps_url} target="_blank" rel="noreferrer">Google Maps ↗</a></dd></div>}
        </dl>
      </Section>
      <Section title={t('cust.visits')}>
        {!d.visits.length ? <p className="muted">{t('v.none')}</p> : <ul className="list">{d.visits.map((v: any) => (
          <li key={v.id} className="item"><Link to={`/visits/${v.id}`}><b>{v.reference ?? `#${v.id}`} · {v.employee_name}</b>
            <span className="muted">{when(v.submitted_at ?? v.created_at)} · {v.progress.percent}%</span><Progress percent={v.progress.percent} /></Link>
            <Badge value={v.status === 'draft' && v.review_status === 'not_submitted' ? null : v.review_status} options={REVIEW_STATUS} tone={v.review_status === 'approved' ? 'good' : v.review_status === 'pending' ? 'warn' : 'bad'} /></li>
        ))}</ul>}
      </Section>
      <Section title={t('cust.followups')}>
        <ul className="list">{d.followups.map((f: any) => <FollowupRow key={f.id} f={f} onDone={reload} canAct={mine} />)}</ul>
        {mine && <form className="inline-form" onSubmit={(e) => { e.preventDefault(); fuAction.run(async () => { await api(`/customers/${c.id}/followups`, fu); setFu({ due_date: '', note: '' }); reload(); }); }}>
          <b>{t('cust.addFollowup')}</b>
          <div className="field"><label htmlFor="fu-date">{t('cust.dueDate')}</label><input id="fu-date" type="date" value={fu.due_date} onChange={(e) => setFu({ ...fu, due_date: e.target.value })} required /></div>
          <div className="field"><label htmlFor="fu-note">{t('cust.note')}</label><input id="fu-note" value={fu.note} onChange={(e) => setFu({ ...fu, note: e.target.value })} /></div>
          <ErrorBox error={fuAction.error} />
          <button type="submit" disabled={fuAction.busy}>{t('common.save')}</button>
        </form>}
      </Section>
      {d.requirements.length > 0 && <Section title={t('cust.requirements')}><ul className="list">{d.requirements.map((r: any) => <li key={r.id} className="item"><span><b>{r.code}</b> {r.title}</span><span className="muted small">{r.need} · {r.priority ?? '—'}</span></li>)}</ul></Section>}
      <Section title={t('cust.history')}><ul className="timeline">{d.activities.map((a: any) => <li key={a.id}>{a.summary}<div className="muted small">{when(a.created_at)} · {a.user_name ?? ''}</div></li>)}</ul></Section>
    </>
  );
}

function FollowupRow({ f, onDone, canAct }: { f: any; onDone(): void; canAct: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState('');
  const { busy, error, run } = useAction();
  return (
    <li className="item col">
      <div className="row"><span><b>{day(f.due_date)}</b> · {f.assigned_name}{f.note ? ` · ${f.note}` : ''}</span>{f.done_at ? <span className="badge good">✓</span> : canAct && !open && <button type="button" onClick={() => setOpen(true)}>{t('cust.done')}</button>}</div>
      {f.done_at && <span className="muted small">{f.outcome}</span>}
      {open && <form className="inline-form" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/followups/${f.id}/done`, { outcome }); setOpen(false); onDone(); }); }}>
        <div className="field"><label htmlFor={`out-${f.id}`}>{t('cust.outcome')}</label><textarea id={`out-${f.id}`} rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} required /></div>
        <ErrorBox error={error} />
        <div className="actions"><button type="submit" className="primary" disabled={busy}>{t('common.save')}</button><button type="button" onClick={() => setOpen(false)}>{t('common.cancel')}</button></div>
      </form>}
    </li>
  );
}

