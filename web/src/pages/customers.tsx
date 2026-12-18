import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ActionForm, ApiError, Badge, Btn, Card, ErrorBox, Facts, Fields, Loading, Page, Table, Tabs, api, day, field, money, useAction, useLoad, useMe, useT, when, type UiField } from '../ui';
import { AssignmentHistory } from './salesteam';
import { CustomerPortalCard } from './customerportal';
import { AGREEMENT_STATUS, ANDROID_STATUS, CRD_STATUS, CUSTOMER_FIELDS, FEASIBILITY, COMPLEXITY, EXTRA_COST, REQ_APPROVAL, CONFIRM_METHOD, LEAD_STATUS, NEED, PRINTER_COMPAT, PRIORITY, PROJECT_STAGES, QUOTE_STATUS, TICKET_CATEGORY, TICKET_STATUS, labelOf, validate } from '../../../shared/core';
import workflow from '../../../shared/workflow.json';

export function Customers() {
  const t = useT();
  const { can } = useMe();
  const [sp] = useSearchParams();
  const [f, set] = useState({ search: '', status: '', kind: '', sort: 'newest', page: 1, assigned: sp.get('assigned') ?? '' });
  const { data, error } = useLoad(`/customers?${new URLSearchParams(f as any)}`, { cache: true });
  const up = (k: string, v: string | number) => set((s) => ({ ...s, page: 1, [k]: v }));
  return (
    <Page title={t('Leads & customers', 'Lead ও গ্রাহক')} actions={can('customers.create') && <Link className="button primary" to="/customers/new" data-testid="new-lead">+ {t('New lead', 'নতুন Lead')}</Link>}>
      <Card>
        <div className="grid">
          <input aria-label={t('Search', 'খুঁজুন')} placeholder={t('Search name, phone or city', 'নাম, phone বা শহর খুঁজুন')} value={f.search} onChange={(e) => up('search', e.target.value)} />
          <select aria-label={t('Status', 'অবস্থা')} value={f.status} onChange={(e) => up('status', e.target.value)}><option value="">{t('All statuses', 'সব অবস্থা')}</option>{LEAD_STATUS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select>
          <select aria-label={t('Type', 'ধরন')} value={f.kind} onChange={(e) => up('kind', e.target.value)}><option value="">{t('Leads and customers', 'Lead ও গ্রাহক')}</option><option value="lead">{t('Leads only', 'শুধু Lead')}</option><option value="customer">{t('Customers only', 'শুধু গ্রাহক')}</option></select>
          <select aria-label={t('Sort', 'সাজান')} value={f.sort} onChange={(e) => up('sort', e.target.value)}><option value="newest">{t('Newest first', 'নতুন আগে')}</option><option value="updated">{t('Recently updated', 'সম্প্রতি বদলানো')}</option><option value="followup">{t('Follow-up date', 'Follow-up-এর তারিখ')}</option><option value="name">{t('Name', 'নাম')}</option></select>
        </div>
        {!data ? <Loading error={error} /> : <>
          <Table rows={data.rows} to={(r: any) => `/customers/${r.id}`} empty={t('No matching records. Your list shows only customers assigned to you unless your role sees all.', 'কিছু পাওয়া যায়নি। আপনার role-এ সব দেখার অনুমতি না থাকলে শুধু আপনাকে দেওয়া গ্রাহক দেখা যায়।')} columns={[
            { head: t('Restaurant', 'Restaurant'), cell: (r: any) => <b>{r.restaurant_name}</b> }, { head: t('City', 'শহর'), cell: (r: any) => r.city }, { head: t('Phone', 'Phone'), cell: (r: any) => <a href={`tel:${r.phone}`}>{r.phone}</a> },
            { head: t('Status', 'অবস্থা'), cell: (r: any) => <Badge value={r.status} options={LEAD_STATUS} /> }, { head: t('Assigned to', 'দায়িত্বে'), cell: (r: any) => r.assigned_name }, { head: t('Follow-up', 'Follow-up'), cell: (r: any) => day(r.followup_date) },
          ]} />
          {data.total > data.pageSize && <div className="actions"><button type="button" disabled={f.page <= 1} onClick={() => set({ ...f, page: f.page - 1 })}>←</button><span>{f.page} / {Math.ceil(data.total / data.pageSize)}</span><button type="button" disabled={f.page * data.pageSize >= data.total} onClick={() => set({ ...f, page: f.page + 1 })}>→</button></div>}
        </>}
      </Card>
    </Page>
  );
}

export function NewLead() {
  const t = useT();
  const navigate = useNavigate();
  const [v, set] = useState<Record<string, any>>({ lead_source: 'field' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, run } = useAction();
  const save = (confirm_duplicate = false) => {
    const check = validate(CUSTOMER_FIELDS, v);
    setErrors(check.errors);
    if (Object.keys(check.errors).length) return;
    run(async () => navigate(`/customers/${(await api('/customers', { ...v, confirm_duplicate })).id}`, { replace: true }));
  };
  const dups = (error as ApiError | null)?.details?.duplicates;
  return (
    <Page title={t('New lead', 'নতুন Lead')} sub={t('Never write passwords, OTPs, PINs or card details.', 'Password, OTP, PIN বা card-এর তথ্য কখনো লিখবেন না।')}>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate data-testid="lead-form">
          <Fields fields={CUSTOMER_FIELDS} values={v} errors={errors} onChange={(k, val) => set((s) => ({ ...s, [k]: val }))} />
          {Object.keys(errors).length > 0 && <div className="alert bad">{t('Fill in the fields marked below.', 'চিহ্নিত ঘরগুলো পূরণ করুন।')}</div>}
          <ErrorBox error={error} />
          {dups && <div className="alert warn">{dups.map((d: any) => <p key={d.id}><b>{d.restaurant_name}</b> · {d.city} · {d.assigned_name}</p>)}<button type="button" onClick={() => save(true)}>{t('This is a different business. Add anyway.', 'এটি আলাদা ব্যবসা। তবুও যোগ করুন।')}</button></div>}
          <div className="actions"><button type="submit" className="primary" disabled={busy}>{t('Save lead', 'Lead save করুন')}</button></div>
        </form>
      </Card>
    </Page>
  );
}

export function Followups() {
  const t = useT();
  const { data, error, reload } = useLoad<any[]>('/followups', { cache: true });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return (
    <Page title={t('My follow-ups', 'আমার follow-up')}>
      <Card>{!data ? <Loading error={error} /> : <Table rows={data} columns={[
        { head: t('Restaurant', 'Restaurant'), cell: (r) => <Link to={`/customers/${r.customer_id}`}>{r.restaurant_name}</Link> },
        { head: t('Due', 'তারিখ'), cell: (r) => <Badge value={day(r.due_date)} tone={r.due_date <= today ? 'bad' : ''} /> }, { head: t('Note', 'নোট'), cell: (r) => r.note }, { head: t('Phone', 'Phone'), cell: (r) => <a href={`tel:${r.phone}`}>{r.phone}</a> },
        { head: '', cell: (r) => <ActionForm label={t('Done', 'হয়েছে')} fields={[field('outcome', 'What happened', 'কী হল', 'textarea', { required: true })]} submit={async (v) => { await api(`/followups/${r.id}/done`, v); reload(); }} /> },
      ]} />}</Card>
    </Page>
  );
}

export function WorkflowPanel({ w }: { w: any }) {
  const t = useT();
  return (
    <>
      <Card title={`${t('Process stage', 'Process-এর ধাপ')}${w.cycle > 1 ? ` · ${t('Opportunity', 'সুযোগ')} ${w.cycle}` : ''}`}>
        <ol className="stages">{workflow.stages.map((s: any) => { const done = w.stages[s.num - 1].done; return <li key={s.num} className={`${done ? 'done' : ''} ${w.current === s.num ? 'current' : ''}`}><b>{done ? '✓' : s.num}</b><span>{t(s.en, s.bn)}</span></li>; })}</ol>
      </Card>
      <Card title={t('Decisions', 'সিদ্ধান্ত')}>
        <ul className="decisions">{workflow.decisions.map((d: any) => { const a = w.decisions[d.key]; return <li key={d.key}><span>{t(d.en, d.bn)}{a !== 'pending' && <small className="muted"> → {t((a === 'yes' ? d.yes : d.no) as [string, string])}</small>}</span><Badge value={a === 'pending' ? t('Not decided', 'ঠিক হয়নি') : a === 'yes' ? t('Yes', 'হ্যাঁ') : t('No', 'না')} tone={a === 'yes' ? 'good' : a === 'no' ? 'bad' : ''} /></li>; })}</ul>
      </Card>
    </>
  );
}

const lineHint = (t: ReturnType<typeof useT>) => t('One item per line:  description | quantity | price', 'প্রতি লাইনে একটি item:  বিবরণ | পরিমাণ | দাম');

export function Customer() {
  const t = useT();
  const { id } = useParams();
  const { can, options } = useMe();
  const navigate = useNavigate();
  const { data: d, error, reload } = useLoad(`/customers/${id}`);
  const [tab, setTab] = useState('overview');
  if (!d) return <Loading error={error} />;
  const c = d.customer;
  const done = async (p: Promise<unknown>) => { await p; reload(); };
  const post = (path: string) => (v: object) => done(api(path, v));
  const tabs: [string, string][] = [['overview', t('Overview', 'সারাংশ')], ['requirements', t('Visits & requirements', 'Visit ও চাহিদা')], ['sales', t('CRD & sales', 'CRD ও বিক্রি')], ['care', t('Support & feedback', 'Support ও মতামত')], ['history', t('Files & history', 'File ও ইতিহাস')]];
  const approvedCrd = d.crds.some((x: any) => x.status === 'approved' && x.cycle === c.cycle);
  const openCrd = d.crds.some((x: any) => !['approved', 'rejected', 'superseded'].includes(x.status));

  return (
    <Page title={c.restaurant_name} sub={<>{c.business_name} · {c.city} · <Badge value={c.status} options={LEAD_STATUS} /> {c.is_customer && <Badge value={t('Customer', 'গ্রাহক')} tone="good" />}</>}
      actions={<>
        <a className="button" href={`tel:${c.phone}`}>📞 {c.phone}</a>
        {c.maps_url && <a className="button" href={c.maps_url} target="_blank" rel="noreferrer">{t('Map', 'Map')}</a>}
        {can('visits.create') && <Btn kind="primary" onClick={async () => navigate(`/visits/${(await api(`/customers/${id}/visits`, {})).id}`)}>{t('Field visit', 'Field visit')}</Btn>}
      </>}>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {tab === 'overview' && <>
        <Card title={t('Details', 'বিবরণ')}>
          <Facts items={[...CUSTOMER_FIELDS.filter((f) => c[f.key] !== null && c[f.key] !== '' && !['restaurant_name', 'business_name'].includes(f.key)).map((f): [string, any] => [t(f.label), f.type === 'date' ? day(c[f.key]) : f.options ? t(labelOf(f.options, c[f.key])) : c[f.key]]),
            [t('Assigned to', 'দায়িত্বে'), c.assigned_name], [t('Created', 'তৈরি'), `${day(c.created_at)} · ${c.created_by_name ?? ''}`], ...(c.status_reason ? [[t('Reason', 'কারণ'), c.status_reason] as [string, any]] : [])]} />
          <div className="actions">
            {can('customers.edit') && <ActionForm label={t('Edit details', 'তথ্য বদলান')} fields={CUSTOMER_FIELDS as UiField[]} initial={Object.fromEntries(CUSTOMER_FIELDS.map((f) => [f.key, c[f.key] ?? '']))} submit={(v) => done(api(`/customers/${id}`, v, 'PATCH'))} />}
            {can('customers.edit') && <ActionForm label={t('Change status', 'অবস্থা বদলান')} name="status" fields={[field('status', 'Status', 'অবস্থা', 'select', { options: LEAD_STATUS, required: true }), field('reason', 'Reason (needed for Lost / On hold)', 'কারণ (Lost / স্থগিত হলে লাগবে)', 'textarea')]} initial={{ status: c.status }} submit={post(`/customers/${id}/status`)} />}
            {can('customers.assign') && <ActionForm label={t('Assign / add to team', 'দায়িত্ব দিন / team-এ নিন')} name="assign" fields={[field('user_id', 'Employee', 'কর্মী', 'select', { options: options(), required: true }), field('as', 'As', 'কীভাবে', 'select', { options: [['owner', ['Owner of this customer', 'এই গ্রাহকের দায়িত্বে']], ['team', ['Team member', 'Team সদস্য']]], required: true }), field('reason', 'Reason (kept in the ownership history)', 'কারণ (দায়িত্বের ইতিহাসে থাকবে)')]} initial={{ as: 'team' }} submit={post(`/customers/${id}/assign`)} />}
            {!c.is_customer && can('customers.edit') && d.agreements.some((a: any) => a.status === 'accepted') && <Btn onClick={() => done(api(`/customers/${id}/convert`, {}))}>{t('Convert to customer', 'গ্রাহকে রূপান্তর')}</Btn>}
          </div>
        </Card>
        <AssignmentHistory customerId={c.id} />
        <CustomerPortalCard customerId={c.id} attachments={d.attachments} onChange={reload} />
        <WorkflowPanel w={d.workflow} />
        <Card title={t('Follow-ups and communication', 'Follow-up ও যোগাযোগ')}>
          <Table rows={d.followups} empty={t('No follow-ups set.', 'কোনো follow-up নেই।')} columns={[{ head: t('Due', 'তারিখ'), cell: (r: any) => day(r.due_date) }, { head: t('Who', 'কে'), cell: (r: any) => r.assigned_name }, { head: t('Note', 'নোট'), cell: (r: any) => r.note }, { head: t('Outcome', 'ফলাফল'), cell: (r: any) => r.done_at ? r.outcome : <ActionForm label={t('Done', 'হয়েছে')} fields={[field('outcome', 'What happened', 'কী হল', 'textarea', { required: true })]} submit={post(`/followups/${r.id}/done`)} /> }]} />
          <div className="actions">
            <ActionForm label={t('Add a note or call', 'নোট বা call লিখুন')} name="note" fields={[field('channel', 'Type', 'ধরন', 'select', { options: [['call', ['Call', 'Call']], ['meeting', ['Meeting', 'Meeting']], ['message', ['Message', 'Message']], ['email', ['Email', 'Email']], ['note', ['Note', 'নোট']]], required: true }), field('text', 'What was said', 'কী কথা হল', 'textarea', { required: true })]} initial={{ channel: 'call' }} submit={post(`/customers/${id}/notes`)} />
            {can('customers.edit', 'visits.create') && <ActionForm label={t('Set a follow-up', 'Follow-up ঠিক করুন')} fields={[field('due_date', 'Date', 'তারিখ', 'date', { required: true }), field('note', 'Note', 'নোট')]} submit={post(`/customers/${id}/followups`)} />}
          </div>
        </Card>
      </>}

      {tab === 'requirements' && <>
        <Card title={t('Field visits', 'Field visit')}>
          <Table rows={d.visits} to={(v: any) => `/visits/${v.id}`} columns={[{ head: t('Visit', 'Visit'), cell: (v: any) => `#${v.id} · ${day(v.submitted_at ?? v.created_at)}` }, { head: t('Employee', 'কর্মী'), cell: (v: any) => v.employee_name }, { head: t('Status', 'অবস্থা'), cell: (v: any) => <Badge value={v.status === 'draft' ? t('Draft', 'খসড়া') : t('Submitted', 'জমা হয়েছে')} tone={v.status === 'draft' ? 'warn' : 'good'} /> }]} />
        </Card>
        <Card title={t('Requirements', 'চাহিদা')}>
          <Table rows={d.requirements} columns={[
            { head: 'Code', cell: (r: any) => <>{r.code}{r.cycle !== c.cycle && <small className="muted"> ({t('earlier', 'আগের')})</small>}</> },
            { head: t('Requirement', 'চাহিদা'), cell: (r: any) => <><b>{r.title}</b>{r.description && <div className="muted">{r.description}</div>}{r.acceptance && <div><small>✓ {r.acceptance}</small></div>}</> },
            { head: t('Need', 'প্রয়োজন'), cell: (r: any) => <><Badge value={r.need} options={NEED} /> <Badge value={r.priority} options={PRIORITY} /></> },
            { head: 'Feasibility', cell: (r: any) => <Badge value={r.feasibility} options={FEASIBILITY} /> },
            { head: '', cell: (r: any) => <div className="actions">
              {can('requirements.assess') && <ActionForm label={t('Assess', 'যাচাই')} name={`assess-${r.id}`} fields={[field('feasibility', 'Feasibility', 'Feasibility', 'select', { options: FEASIBILITY, required: true }), field('complexity', 'Complexity', 'জটিলতা', 'select', { options: COMPLEXITY }), field('extra_cost', 'Extra cost?', 'বাড়তি খরচ?', 'select', { options: EXTRA_COST }), field('approval_status', 'Approval', 'অনুমোদন', 'select', { options: REQ_APPROVAL }), field('responsible_team', 'Responsible team', 'কোন team'), field('assess_note', 'Note', 'নোট', 'textarea')]} initial={r} submit={(v) => done(api(`/requirements/${r.id}`, { feasibility: v.feasibility, complexity: v.complexity, extra_cost: v.extra_cost, approval_status: v.approval_status, responsible_team: v.responsible_team, assess_note: v.assess_note }, 'PATCH'))} />}
              {can('crd.manage') && <ActionForm label={t('Write criteria', 'শর্ত লিখুন')} name={`criteria-${r.id}`} fields={[field('behavior', 'Expected behaviour', 'কীভাবে কাজ করবে', 'textarea'), field('acceptance', 'Acceptance criteria', 'গ্রহণের শর্ত', 'textarea')]} initial={{ behavior: r.behavior ?? '', acceptance: r.acceptance ?? '' }} submit={(v) => done(api(`/requirements/${r.id}/text`, v, 'PATCH'))} />}
            </div> },
          ]} />
        </Card>
        <Card title={t('Printers and Android printing', 'Printer ও Android printing')}>
          <p>{t('Android printing status', 'Android printing-এর অবস্থা')}: {c.android_requested ? <Badge value={c.android_status} options={ANDROID_STATUS} /> : <Badge value={t('Not requested', 'চাওয়া হয়নি')} />} {c.android_note && <span className="muted">{c.android_note}</span>}</p>
          <div className="alert info">{t('One Admin Android device is the printer server. Waiter phones are never printer servers. Do not promise printing until a physical test passes.', 'একটি Admin Android device-ই printer server। Waiter-এর phone কখনো printer server নয়। হাতে-কলমে test পাস না করা পর্যন্ত printing-এর প্রতিশ্রুতি দেবেন না।')}</div>
          {can('requirements.assess') && c.android_requested && <ActionForm label={t('Record Android validation', 'Android যাচাই লিখুন')} fields={[field('status', 'Status', 'অবস্থা', 'select', { options: ANDROID_STATUS, required: true }), field('note', 'What was tested and the result', 'কী test হল ও ফলাফল', 'textarea')]} initial={{ status: c.android_status }} submit={post(`/customers/${id}/android`)} />}
          <Table rows={d.printers} empty={t('No printers recorded.', 'কোনো printer লেখা নেই।')} columns={[
            { head: t('Purpose', 'কাজ'), cell: (p: any) => p.purpose }, { head: 'Model', cell: (p: any) => `${p.brand ?? ''} ${p.model}` }, { head: t('Connection', 'সংযোগ'), cell: (p: any) => `${p.connection} · ${p.paper}` },
            { head: 'Compatibility', cell: (p: any) => <><Badge value={p.compatibility} options={PRINTER_COMPAT} />{p.test_note && <div className="muted">{p.test_note}</div>}</> },
            { head: '', cell: (p: any) => can('requirements.assess') && <ActionForm label={t('Record test', 'Test লিখুন')} fields={[field('compatibility', 'Result', 'ফলাফল', 'select', { options: PRINTER_COMPAT, required: true }), field('test_note', 'What physical test was run', 'হাতে-কলমে কী test হল', 'textarea')]} submit={post(`/printers/${p.id}/compatibility`)} /> },
          ]} />
        </Card>
      </>}

      {tab === 'sales' && <>
        <Card title={t('Customer Requirement Document (CRD)', 'গ্রাহকের চাহিদার নথি (CRD)')}
          actions={can('crd.manage') && !openCrd && <Btn kind="primary" onClick={async () => navigate(`/crds/${(await api(`/customers/${id}/crds`, {})).id}`)}>{t('Create CRD', 'CRD বানান')}</Btn>}>
          <Table rows={d.crds} to={(x: any) => `/crds/${x.id}`} columns={[{ head: 'Version', cell: (x: any) => `CRD v${x.version}` }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <Badge value={x.status} options={CRD_STATUS} /> }, { head: t('Created', 'তৈরি'), cell: (x: any) => day(x.created_at) }, { head: t('Note', 'নোট'), cell: (x: any) => x.note }]} />
        </Card>
        {can('quotation.view') && <Card title={t('Quotations', 'Quotation')}>
          <Table rows={d.quotations} to={(x: any) => `/quotations/${x.id}`} columns={[{ head: t('Number', 'নম্বর'), cell: (x: any) => `${x.number} v${x.version}` }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <><Badge value={x.status} options={QUOTE_STATUS} />{x.superseded && <small className="muted"> {t('replaced', 'বদলানো')}</small>}</> }, { head: t('Total', 'মোট'), num: true, cell: (x: any) => money(x.total) }, { head: t('Valid until', 'মেয়াদ'), cell: (x: any) => day(x.valid_until) }]} />
          {can('quotation.manage') && (approvedCrd ? <div className="actions"><NewQuotation customerId={c.id} /></div> : <p className="muted">{t('A quotation can be prepared after the customer approves the CRD.', 'গ্রাহক CRD অনুমোদন করলে quotation বানানো যাবে।')}</p>)}
        </Card>}
        {d.agreements.length > 0 && <Card title={t('Agreements', 'Agreement')}>
          <Table rows={d.agreements} columns={[{ head: 'Quotation', cell: (a: any) => a.quotation_number }, { head: t('Signed by', 'স্বাক্ষরকারী'), cell: (a: any) => `${a.signatory} · ${day(a.signed_on)}` }, { head: t('Status', 'অবস্থা'), cell: (a: any) => <Badge value={a.status} options={AGREEMENT_STATUS} /> }, { head: '', cell: (a: any) => a.status === 'accepted' && can('handover.manage') && !d.projects.some((p: any) => p.agreement_id === a.id) && <Btn kind="primary" onClick={async () => navigate(`/projects/${(await api(`/agreements/${a.id}/project`, {})).id}`)}>{t('Start handover', 'Handover শুরু')}</Btn> }]} />
        </Card>}
        {d.projects.length > 0 && <Card title={t('Projects', 'Project')}><Table rows={d.projects} to={(p: any) => `/projects/${p.id}`} columns={[{ head: 'Code', cell: (p: any) => p.code }, { head: t('Name', 'নাম'), cell: (p: any) => p.name }, { head: t('Stage', 'ধাপ'), cell: (p: any) => <Badge value={p.stage} options={PROJECT_STAGES} /> }]} /></Card>}
      </>}

      {tab === 'care' && <>
        <Card title={t('Support tickets', 'Support ticket')}>
          <Table rows={d.tickets} to={(x: any) => `/tickets/${x.id}`} columns={[{ head: t('Title', 'শিরোনাম'), cell: (x: any) => x.title }, { head: t('Priority', 'গুরুত্ব'), cell: (x: any) => <Badge value={x.priority} options={PRIORITY} /> }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <Badge value={x.status} options={TICKET_STATUS} /> }]} />
          {can('ticket.manage') && <div className="actions"><ActionForm label={t('New ticket', 'নতুন ticket')} fields={[field('title', 'Title', 'শিরোনাম', 'text', { required: true }), field('category', 'Category', 'ধরন', 'select', { options: TICKET_CATEGORY, required: true }), field('priority', 'Priority', 'গুরুত্ব', 'select', { options: PRIORITY, required: true }), field('assigned_to', 'Assign to', 'কাকে দেবেন', 'select', { options: options() }), field('due_date', 'Due date', 'শেষ তারিখ', 'date'), field('description', 'Description', 'বিবরণ', 'textarea', { required: true })]} initial={{ priority: 'medium' }} submit={post(`/customers/${id}/tickets`)} /></div>}
        </Card>
        {c.is_customer && <Card title={t('Feedback and repeat business', 'মতামত ও পুনরায় ব্যবসা')}>
          <Table rows={d.feedback} columns={[{ head: t('Date', 'তারিখ'), cell: (x: any) => day(x.created_at) }, { head: 'Rating', cell: (x: any) => `${x.rating}/5` }, { head: t('Comment', 'মন্তব্য'), cell: (x: any) => x.comment }, { head: t('New requirement', 'নতুন চাহিদা'), cell: (x: any) => (x.new_requirement ? t('Yes', 'হ্যাঁ') : t('No', 'না')) }]} />
          {can('feedback.record') && <div className="actions"><ActionForm label={t('Record feedback', 'মতামত লিখুন')} fields={[field('rating', 'Rating (1-5)', 'Rating (১-৫)', 'number', { required: true }), field('comment', 'Comment', 'মন্তব্য', 'textarea'), field('new_requirement', 'The customer has a new requirement', 'গ্রাহকের নতুন চাহিদা আছে', 'check')]} submit={post(`/customers/${id}/feedback`)} /></div>}
        </Card>}
      </>}

      {tab === 'history' && <>
        <Card title={t('Files', 'File')}>
          <Table rows={d.attachments} columns={[{ head: t('File', 'File'), cell: (a: any) => <a href={`/api/attachments/${a.id}`}>{a.filename}</a> }, { head: t('Belongs to', 'কীসের'), cell: (a: any) => a.entity_type }, { head: t('Added by', 'যোগ করেছেন'), cell: (a: any) => `${a.uploaded_by_name} · ${when(a.uploaded_at)}` }]} />
          <div className="actions"><ActionForm label={t('Add a file', 'File যোগ করুন')} upload={{ customerId: c.id, entity: 'customer' }} fields={[field('file', 'PDF, image, DOCX, XLSX, TXT or CSV (max 10 MB)', 'PDF, ছবি, DOCX, XLSX, TXT বা CSV (সর্বোচ্চ ১০ MB)', 'file', { required: true })]} submit={async (v) => { if (!v.attachment_id) throw new ApiError(422, 'invalid', { en: 'Choose a file.', bn: 'একটি file বেছে নিন।' }); reload(); }} /></div>
        </Card>
        <Card title={t('Timeline (never deleted)', 'সময়রেখা (কখনো মোছা হয় না)')}>
          <ul className="timeline">{d.activities.map((a: any) => <li key={a.id}><b>{a.summary}</b><div className="muted">{when(a.created_at)} · {a.user_name}</div></li>)}</ul>
        </Card>
      </>}
    </Page>
  );
}

export { CONFIRM_METHOD, lineHint };
import { NewQuotation } from './documents';
