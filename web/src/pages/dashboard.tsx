import { useState } from 'react';
import { ErrorBox, Card, Loading, Page, Table, money, useAction, useLoad, useMe, useT, usePrefs } from '../ui';
import { LEAD_STATUS, type L } from '../../../shared/core';

const RANGES: [string, L][] = [['today', ['Today', 'আজ']], ['week', ['This week', 'এই সপ্তাহ']], ['month', ['This month', 'এই মাস']], ['all', ['All time', 'সব সময়']], ['custom', ['Custom', 'নিজে বেছে']]];

function useRange() {
  const [range, setRange] = useState('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = range === 'custom' ? (from && to ? `range=custom&from=${from}&to=${to}` : null) : `range=${range}`;
  const t = useT();
  const picker = (
    <div className="actions">
      <div className="seg" role="group" aria-label={t('Date range', 'তারিখের সীমা')}>{RANGES.map(([k, l]) => <button type="button" key={k} aria-pressed={range === k} onClick={() => setRange(k)}>{t(l)}</button>)}</div>
      {range === 'custom' && <><input type="date" aria-label={t('From', 'থেকে')} value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} /><input type="date" aria-label={t('To', 'পর্যন্ত')} value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} /></>}
    </div>
  );
  return { query, picker };
}

const PERIOD: [string, L][] = [['new_leads', ['New leads', 'নতুন Lead']], ['visits', ['Site visits submitted', 'জমা হওয়া visit']], ['quotations_sent', ['Quotations sent', 'পাঠানো quotation']], ['delivered', ['Projects delivered', 'Delivery হওয়া project']], ['change_requests', ['Change requests', 'Change request']], ['tickets_opened', ['Tickets opened', 'নতুন ticket']], ['payment_received', ['Payment received', 'পাওয়া টাকা']]];
const NOW: [string, L][] = [
  ['total_leads', ['Total open leads', 'মোট Lead']], ['status_new', ['New', 'নতুন']], ['status_contacted', ['Contacted', 'যোগাযোগ হয়েছে']], ['status_interested', ['Interested', 'আগ্রহী']], ['meetings', ['Meetings scheduled', 'Meeting ঠিক']], ['site_visits', ['Site visit completed', 'Site visit হয়েছে']],
  ['pending_crd', ['Pending requirement documents', 'বাকি CRD']], ['awaiting_approval', ['Awaiting approval', 'অনুমোদনের অপেক্ষায়']], ['active_customers', ['Active customers', 'সক্রিয় গ্রাহক']], ['active_projects', ['Active projects', 'চলতি project']], ['in_development', ['Under development', 'Development চলছে']],
  ['pending_qa', ['Pending QA', 'QA বাকি']], ['pending_customer', ['Pending customer approval', 'গ্রাহকের অনুমোদন বাকি']], ['pending_invoices', ['Pending invoices', 'বাকি invoice']], ['outstanding', ['Outstanding amount', 'বকেয়া টাকা']], ['open_tickets', ['Open support tickets', 'খোলা ticket']], ['open_changes', ['Open change requests', 'চলতি change request']],
];
const MONEY = ['payment_received', 'outstanding'];

export function Dashboard() {
  const t = useT();
  const { can } = useMe();
  const { query, picker } = useRange();
  const { data, error } = useLoad(query && `/dashboard?${query}`, { cache: true });
  const stats = (defs: [string, L][], values: Record<string, number>) => (
    <div className="stats">{defs.filter(([k]) => values[k] !== undefined).map(([k, l]) => <div className="stat" key={k} data-testid={`stat-${k}`}><b>{MONEY.includes(k) ? money(values[k]) : values[k]}</b><span>{t(l)}</span></div>)}</div>
  );
  const max = Math.max(1, ...(data?.pipeline.map((p: any) => p.n) ?? []));
  return (
    <Page title={t('Dashboard', 'Dashboard')} sub={can('dashboard.management') ? t('Whole company', 'পুরো কোম্পানি') : t('Your work only', 'শুধু আপনার কাজ')}>
      {picker}
      {!data ? <Loading error={error} /> : <>
        <h3>{t('In the selected period', 'বেছে নেওয়া সময়ে')}</h3>{stats(PERIOD, data.period)}
        <h3>{t('Right now', 'এই মুহূর্তে')}</h3>{stats(NOW, data.now)}
        <Card title={t('Pipeline by status', 'অবস্থা অনুযায়ী pipeline')}>
          <div className="bars">{LEAD_STATUS.map(([k, l]) => { const n = data.pipeline.find((p: any) => p.status === k)?.n ?? 0; return n ? <div key={k}><span>{t(l)}</span><span><i style={{ width: `${(n / max) * 100}%` }} /></span><b>{n}</b></div> : null; })}</div>
          {!data.pipeline.length && <p className="empty">{t('No leads yet.', 'এখনো কোনো Lead নেই।')}</p>}
        </Card>
        {data.employees.length > 0 && <Card title={t('Employee performance (selected period)', 'কর্মীর কাজ (বেছে নেওয়া সময়)')}>
          <Table rows={data.employees.map((r: any[], id: number) => ({ id, r }))} columns={data.employee_columns.map((c: L, i: number) => ({ head: t(c), num: i > 1, cell: (x: any) => (x.r[i]?.label ? t(x.r[i].label) : x.r[i]) }))} />
        </Card>}
      </>}
    </Page>
  );
}

export function Reports() {
  const t = useT();
  const { lang } = usePrefs();
  const { can, options } = useMe();
  const list = useLoad<{ key: string; title: L }[]>('/reports', { cache: true });
  const [key, setKey] = useState('lead_conversion');
  const [employee, setEmployee] = useState('');
  const [customer, setCustomer] = useState('');
  const [project, setProject] = useState('');
  const { query, picker } = useRange();
  const customers = useLoad('/customers?sort=name');
  const projects = useLoad<any[]>('/projects');
  const filters = [employee && `employee=${employee}`, customer && `customer=${customer}`, project && `project=${project}`].filter(Boolean).join('&');
  const path = query && `/reports/${key}?${query}${filters ? '&' + filters : ''}`;
  const { data, error } = useLoad(path);
  const download = useAction();
  const save = (format: string) => download.run(async () => {
    const r = await fetch(`/api${path}&format=${format}&lang=${lang}`, { credentials: 'same-origin' });
    if (!r.ok) throw new Error((await r.json()).message[lang]);
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: `${key}.${format}` });
    a.click(); URL.revokeObjectURL(a.href);
  });
  const select = (label: string, value: string, set: (v: string) => void, opts: [string, string][]) => (
    <div className="field"><label>{label}<select value={value} onChange={(e) => set(e.target.value)}><option value="">{t('All', 'সব')}</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label></div>
  );
  return (
    <Page title={t('Reports', 'Report')} actions={path && ['csv', 'xlsx', 'pdf'].map((f) => <button type="button" key={f} disabled={download.busy} onClick={() => save(f)}>⬇ {f === 'xlsx' ? 'Excel' : f.toUpperCase()}</button>)}>
      <Card>
        <div className="grid">
          <div className="field"><label>{t('Report', 'Report')}<select data-testid="report-key" value={key} onChange={(e) => setKey(e.target.value)}>{list.data?.map((r) => <option key={r.key} value={r.key}>{t(r.title)}</option>)}</select></label></div>
          {can('employees.view', 'dashboard.management') && select(t('Employee', 'কর্মী'), employee, setEmployee, options().map((o) => [o[0], o[1][0]]))}
          {select(t('Customer', 'গ্রাহক'), customer, setCustomer, (customers.data?.rows ?? []).map((c: any) => [String(c.id), c.restaurant_name]))}
          {select(t('Project', 'Project'), project, setProject, (projects.data ?? []).map((p) => [String(p.id), p.code]))}
        </div>
        {picker}
      </Card>
      <ErrorBox error={download.error} />
      <Card>{!data ? <Loading error={error} /> : <Table rows={data.rows.map((r: any[], id: number) => ({ id, r }))} columns={data.columns.map((c: L, i: number) => ({ head: t(c), cell: (x: any) => { const v = x.r[i]; return v?.label ? t(v.label) : v ?? '—'; } }))} />}</Card>
    </Page>
  );
}
