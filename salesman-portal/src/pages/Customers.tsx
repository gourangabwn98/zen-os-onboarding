import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CUSTOMER_FIELDS, BUSINESS_CATEGORIES, LEAD_STATUS, labelOf, type Field } from '../../../shared/core';
import { STAGE_TITLES } from '../../../shared/lifecycle';
import { iconFor, useStartVisit } from '../actions';
import { api, ApiError, useLoad } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Badge, Empty, ErrorBox, Fields, Loading, Progress, Section, useAction, useDue, type Errors } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;
const statusTone = (s: string) => (s === 'won' ? 'good' : s === 'lost' ? 'bad' : s === 'new' ? 'warn' : 'brand');

/** Debounced value, so searching does not call the server on every key press. */
function useDebounced<T>(v: T, ms = 300) {
  const [x, set] = useState(v);
  useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return x;
}

export function Customers() {
  const { tl } = useT();
  const due = useDue();
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') ?? 'all';
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [limit, setLimit] = useState(20);
  useEffect(() => setLimit(20), [kind, q]);
  const { data, error, reload } = useLoad<any>(`/sp/my-customers?kind=${kind}&search=${encodeURIComponent(q)}&limit=${limit}`, { cache: true });
  const tabs: [string, readonly [string, string]][] = [['all', L2('All', 'সব')], ['lead', L2('Leads', 'Lead')], ['customer', L2('Customers', 'গ্রাহক')], ['lost', L2('Lost', 'হাতছাড়া')]];
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return (
    <>
      <div className="row"><h1>{tl(L2('My customers', 'আমার গ্রাহক'))}</h1><Link to="/customers/new" className="button primary"><Icon name="plus" size="sm" />{tl(L2('Add lead', 'Lead যোগ করুন'))}</Link></div>
      <p className="muted small">{tl(L2('Only customers assigned to you are shown. Tap one to see its full journey.', 'শুধু আপনার দায়িত্বের গ্রাহক দেখানো হয়। পুরো যাত্রা দেখতে চাপুন।'))}</p>
      <input type="search" className="search" placeholder={tl(L2('Search name, phone or city', 'নাম, phone বা শহর দিয়ে খুঁজুন'))} aria-label={tl(L2('Search', 'খুঁজুন'))} value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="chips" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={kind === k} onClick={() => setParams(k === 'all' ? {} : { kind: k })}>{tl(l)}</button>)}</div>
      {!data ? <Loading error={error} onRetry={reload} /> : !data.rows.length ? (
        <Empty icon="users" title={q ? tl(L2('No match', 'কিছু পাওয়া যায়নি')) : tl(L2('No customers here yet', 'এখানে এখনো কোনো গ্রাহক নেই'))} text={tl(L2('Add a lead, or ask your manager to assign customers to you.', 'Lead যোগ করুন, অথবা manager-কে গ্রাহক দিতে বলুন।'))}>
          <Link className="button primary" to="/customers/new">{tl(L2('Add lead', 'Lead যোগ করুন'))}</Link>
        </Empty>
      ) : <>
        <p className="xs faint">{tl(L2(`${data.total} found`, `${data.total}টি পাওয়া গেছে`))}</p>
        <ul className="list">{data.rows.map((r: any) => (
          <li key={r.customer.id}>
            <Link to={`/customers/${r.customer.id}`} className="tcard link">
              <span className={`ic ${r.action.owner !== 'me' ? 'wait' : r.action.priority === 'urgent' ? 'urgent' : r.action.priority === 'high' ? 'high' : ''}`}><Icon name={iconFor(r.action)} /></span>
              <div className="body">
                <div className="row" style={{ flexWrap: 'nowrap' }}><span className="title grow">{r.customer.name}</span><Badge value={r.customer.status} options={LEAD_STATUS} tone={statusTone(r.customer.status)} /></div>
                <span className="xs faint">{[r.customer.business_category && tl(labelOf(BUSINESS_CATEGORIES, r.customer.business_category)), r.customer.city].filter(Boolean).join(' · ')}</span>
                <span className="sub"><b>{tl(L2('Next: ', 'পরের কাজ: '))}</b>{tl(r.action.title)}</span>
                <div className="row"><span className="xs muted">{tl(STAGE_TITLES[r.journey.current as 'lead'])}</span><Progress percent={r.journey.percent} /><span className="xs muted">{r.journey.percent}%</span></div>
                {r.action.due && <span className={`xs ${r.action.due < today ? 'tone-bad' : 'muted'}`}><Icon name="calendar" size="sm" /> {due(r.action.due, today)}</span>}
              </div>
            </Link>
          </li>
        ))}</ul>
        {data.rows.length < data.total && <button type="button" className="block" onClick={() => setLimit(limit + 20)}>{tl(L2('Load more', 'আরও দেখুন'))}</button>}
      </>}
    </>
  );
}

/* ---------------- new lead ---------------- */
const NEW_KEYS = ['restaurant_name', 'contact_person', 'phone', 'email', 'business_category', 'city', 'address', 'lead_source', 'interested_service', 'notes', 'followup_date'];
const LABELS: Record<string, readonly [string, string]> = {
  restaurant_name: L2('Business name', 'ব্যবসার নাম'), contact_person: L2('Contact person', 'যোগাযোগের ব্যক্তি'), city: L2('City / area', 'শহর / এলাকা'),
  address: L2('Location / address', 'Location / ঠিকানা'), notes: L2('Initial notes', 'প্রথম নোট'), followup_date: L2('Next follow-up date', 'পরের follow-up-এর তারিখ'),
};
const HINTS: Record<string, readonly [string, string]> = {
  phone: L2('Read it back to the customer to be sure.', 'নিশ্চিত হতে গ্রাহককে পড়ে শোনান।'),
  business_category: L2('This decides which questions the visit asks.', 'এর উপর নির্ভর করে visit-এ কোন প্রশ্ন আসবে।'),
  followup_date: L2('When will you contact them next? You will be reminded.', 'পরের বার কবে যোগাযোগ করবেন? App মনে করিয়ে দেবে।'),
};
const NEW_FIELDS: Field[] = NEW_KEYS.map((k) => {
  const f = CUSTOMER_FIELDS.find((x) => x.key === k)!;
  return { ...f, label: LABELS[k] ?? f.label, required: f.required || k === 'business_category' || k === 'contact_person' };
});

export function NewCustomer() {
  const { tl } = useT();
  const nav = useNavigate();
  const [v, set] = useState<Record<string, any>>({ lead_source: 'field' });
  const [dups, setDups] = useState<any[] | null>(null);
  const [reason, setReason] = useState('');
  const [localErr, setLocalErr] = useState<Errors>({});
  const { busy, error, run } = useAction();
  const save = (confirm = false) => {
    const missing: Errors = {};
    for (const f of NEW_FIELDS) if (f.required && !String(v[f.key] ?? '').trim()) missing[f.key] = 'required';
    setLocalErr(missing);
    if (Object.keys(missing).length) { document.getElementById(`new-${Object.keys(missing)[0]}`)?.focus(); return; }
    run(async () => {
      try {
        const body = { ...v, business_name: v.restaurant_name, confirm_duplicate: confirm, duplicate_reason: confirm ? reason : undefined };
        const r = await api('/customers', body);
        nav(`/customers/${r.id}`, { replace: true });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.details?.duplicates) { setDups(e.details.duplicates); return; }
        throw e;
      }
    });
  };
  const errors: Errors = { ...localErr, ...(error?.details && !error.details.duplicates ? error.details : {}) };
  return (
    <>
      <Link to="/customers" className="back"><Icon name="left" size="sm" />{tl(L2('Back', 'ফিরুন'))}</Link>
      <h1>{tl(L2('Add a new lead', 'নতুন Lead যোগ করুন'))}</h1>
      <p className="muted">{tl(L2('A lead is any business that might buy from us. It takes about one minute.', 'যে ব্যবসা আমাদের থেকে কিনতে পারে সেটিই Lead। প্রায় এক মিনিট লাগে।'))}</p>
      <Section>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
          <Fields prefix="new" fields={NEW_FIELDS} values={v} errors={errors} hints={HINTS} onChange={(k, x) => { set((s) => ({ ...s, [k]: x })); setDups(null); }} />
          <ErrorBox error={error} />
          {dups && <div className="alert warn" role="alert"><Icon name="alert" /><div className="grow">
            <b>{tl(L2('This business may already exist', 'এই ব্যবসা হয়তো আগেই আছে'))}</b>
            <ul>{dups.map((d) => <li key={d.id}>{d.restaurant_name} · {d.city} · {tl(L2('owner', 'দায়িত্বে'))}: {d.assigned_name ?? '—'}</li>)}</ul>
            <p className="small">{tl(L2('If it is the same business, do not add it again — ask your manager to assign it to you. If it is a different business, explain why below. Management is notified.', 'একই ব্যবসা হলে আবার যোগ করবেন না — manager-কে আপনাকে দিতে বলুন। আলাদা ব্যবসা হলে নিচে কারণ লিখুন। Management খবর পাবেন।'))}</p>
            <div className="field"><label htmlFor="dup-reason">{tl(L2('Why is this a different business?', 'কেন এটি আলাদা ব্যবসা?'))}</label><input id="dup-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            <button type="button" className="block" disabled={busy || reason.trim().length < 5} onClick={() => save(true)}>{tl(L2('It is a different business — add it', 'এটি আলাদা ব্যবসা — যোগ করুন'))}</button>
          </div></div>}
          <button type="submit" className="primary big block" disabled={busy}>{tl(L2('Save lead', 'Lead save করুন'))}</button>
        </form>
      </Section>
      <p className="muted small">{tl(L2('Fields marked * are required.', '* চিহ্নিত ঘর পূরণ করতে হবে।'))}</p>
    </>
  );
}

/* ---------------- choose a customer to visit ---------------- */
export function PickCustomer() {
  const { tl } = useT();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const { data, error, reload } = useLoad<any[]>(`/sp/customers?search=${encodeURIComponent(q)}`, { cache: true });
  const visit = useStartVisit();
  return (
    <>
      <Link to="/" className="back"><Icon name="left" size="sm" />{tl(L2('Back', 'ফিরুন'))}</Link>
      <h1>{tl(L2('Start a customer visit', 'Customer visit শুরু করুন'))}</h1>
      <p className="muted">{tl(L2('Choose the customer you are visiting. A visit already in progress continues where you stopped.', 'যে গ্রাহকের কাছে যাচ্ছেন তাঁকে বেছে নিন। চলমান visit যেখানে থেমেছিল সেখান থেকে চলবে।'))}</p>
      <input type="search" className="search" placeholder={tl(L2('Search name, phone or city', 'নাম, phone বা শহর দিয়ে খুঁজুন'))} aria-label={tl(L2('Search', 'খুঁজুন'))} value={search} onChange={(e) => setSearch(e.target.value)} />
      <Link to="/customers/new" className="button block"><Icon name="plus" size="sm" />{tl(L2('Not in the list? Add a new lead', 'তালিকায় নেই? নতুন Lead যোগ করুন'))}</Link>
      <ErrorBox error={visit.error} />
      {!data ? <Loading error={error} onRetry={reload} /> : !data.length ? <Empty icon="users" title={tl(L2('No customers found', 'কোনো গ্রাহক পাওয়া যায়নি'))} /> : <ul className="list">
        {data.map((c) => <li key={c.id}><button type="button" className="tcard link pick" style={{ width: '100%' }} disabled={visit.busy} onClick={() => visit.start(c.id)}>
          <span className="ic"><Icon name="map" /></span>
          <span className="body"><span className="title">{c.restaurant_name}</span><span className="sub">{c.city}{c.draft ? ` · ${tl(L2('in progress', 'চলছে'))} ${c.draft.progress.percent}%` : ''}</span></span>
          <Icon name="right" />
        </button></li>)}
      </ul>}
    </>
  );
}
