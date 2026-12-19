/** Admin: Customer Portal management (per customer), Communication Center, and project documents/links. */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ActionForm, Badge, Btn, Card, ErrorBox, Facts, Loading, Page, Table, Tabs, api, day, field, useAction, useLoad, useMe, usePrefs, useT, when } from '../ui';
import { Switch } from './payments';
import { COMM_EVENTS, DELIVERY_STATUS } from '../../../shared/comms';
import { REQ_SECTIONS, REQ_STATUS } from '../../../shared/customerreq';
import { DOC_CATEGORIES } from '../../../shared/customerportal';
import { labelOf, type L, type Opt } from '../../../shared/core';

const STATUS_TONE: Record<string, string> = { sent: 'good', delivered: 'good', read: 'good', failed: 'bad', retry: 'warn', pending: 'warn', processing: 'warn', not_configured: 'warn', skipped: '' };
const CATS: Opt[] = DOC_CATEGORIES.map((c) => [c[0], c[1]] as Opt);
const EVENTS: Opt[] = COMM_EVENTS.map((e) => [e.key, e.title] as Opt);

export function CustomerPortalCard({ customerId, attachments, onChange }: { customerId: number; attachments: any[]; onChange(): void }) {
  const t = useT();
  const { can } = useMe();
  const { data: d, error, reload } = useLoad(`/customers/${customerId}/portal`);
  const [link, setLink] = useState('');
  const [tab, setTab] = useState('access');
  if (!d) return <Card title={t('Customer portal', 'Customer portal')}><Loading error={error} /></Card>;
  const r = d.requirements;
  return (
    <Card title={<>🌐 {t('Customer portal', 'Customer portal')}</>} actions={<a className="button" href="/customer/" target="_blank" rel="noreferrer">{t('Open portal', 'Portal খুলুন')} ↗</a>}>
      <Tabs active={tab} onChange={setTab} tabs={[['access', t('Access', 'Access')], ['requirements', t('Requirements', 'চাহিদা')], ['documents', t('Shared documents', 'ভাগ করা document')], ['messages', t('Messages', 'Message')]]} />
      {tab === 'access' && <>
        {link && <div className="alert warn" role="status">{t('Invitation link (shown once, valid 7 days). It was also queued as an email/WhatsApp message. Share only with this person:', 'আমন্ত্রণের link (একবারই দেখা যাবে, ৭ দিন চলবে)। Email/WhatsApp-এও পাঠানোর জন্য রাখা হয়েছে। শুধু এই ব্যক্তিকে দিন:')} <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{link}</code> <button type="button" onClick={() => setLink('')}>{t('Hide', 'লুকান')}</button></div>}
        <Table rows={d.accounts} empty={t('No portal accounts yet.', 'এখনো portal account নেই।')} columns={[
          { head: t('Name', 'নাম'), cell: (a: any) => <>{a.name}<div className="muted">{a.email}</div></> }, { head: 'Role', cell: (a: any) => a.role },
          { head: t('Last sign-in', 'শেষ sign in'), cell: (a: any) => when(a.last_login_at) }, { head: t('Status', 'অবস্থা'), cell: (a: any) => <Badge value={a.active ? t('Active', 'সক্রিয়') : t('Disabled', 'বন্ধ')} tone={a.active ? 'good' : 'bad'} /> },
          { head: '', cell: (a: any) => can('customers.edit') && <Btn kind={a.active ? 'danger' : undefined} onClick={async () => { await api(`/customer-accounts/${a.id}/active`, { active: !a.active }); reload(); }}>{a.active ? t('Disable', 'বন্ধ') : t('Enable', 'চালু')}</Btn> },
        ]} />
        {d.invites.length > 0 && <p className="muted">{t('Open invitations', 'খোলা আমন্ত্রণ')}: {d.invites.map((i: any) => `${i.email} (${day(i.expires_at)})`).join(', ')}</p>}
        <div className="actions">
          {can('customers.edit') && <ActionForm label={t('Invite to customer portal', 'Customer portal-এ আমন্ত্রণ')} kind="primary" name="portal-invite" fields={[field('name', 'Contact name', 'যোগাযোগের নাম', 'text', { required: true }), field('email', 'Email (used to sign in)', 'Email (sign in-এর জন্য)', 'email', { required: true }), field('phone', 'Mobile (for WhatsApp, optional)', 'Mobile (WhatsApp-এর জন্য, ঐচ্ছিক)', 'phone')]}
            submit={async (v) => { const res = await api(`/customers/${customerId}/portal/invite`, v); setLink(res.link); reload(); }} />}
          {can('customers.edit') && <ActionForm label={t('Message preferences / consent', 'Message-এর পছন্দ / সম্মতি')} name="comm-prefs" fields={[field('email_enabled', 'Send emails', 'Email পাঠানো হবে', 'check'), field('whatsapp_consent', 'Customer agreed to WhatsApp messages', 'গ্রাহক WhatsApp message-এ রাজি', 'check'), field('consent_note', 'How consent was given (required when ticked)', 'কীভাবে সম্মতি দিলেন (টিক দিলে দরকার)')]}
            initial={{ email_enabled: d.preferences.email_enabled !== false, whatsapp_consent: !!d.preferences.whatsapp_consent }} submit={async (v) => { await api(`/customers/${customerId}/comm-prefs`, { email_enabled: !!v.email_enabled, whatsapp_consent: !!v.whatsapp_consent, consent_note: v.consent_note }, 'PUT'); reload(); }} />}
        </div>
        <p className="muted">{t('WhatsApp', 'WhatsApp')}: {d.preferences.whatsapp_consent ? `✓ ${t('consent recorded', 'সম্মতি লেখা')} ${when(d.preferences.whatsapp_consent_at)}` : t('no consent recorded — nothing will be sent', 'সম্মতি নেই — কিছু পাঠানো হবে না')}</p>
      </>}
      {tab === 'requirements' && <>
        {!r ? <p className="empty">{t('The customer has not started the requirement form.', 'গ্রাহক এখনো চাহিদার form শুরু করেননি।')}</p> : <>
          <Facts items={[[t('Status', 'অবস্থা'), <Badge value={r.status} options={REQ_STATUS} />], [t('Version', 'Version'), r.version || '—'], [t('Submitted', 'জমা'), when(r.submitted_at)], [t('Review note', 'Review নোট'), r.review_note]]} />
          {r.status === 'submitted' && can('customers.edit') && <div className="actions">
            <Btn kind="primary" onClick={async () => { await api(`/customers/${customerId}/requirements/review`, { action: 'approve' }); reload(); }}>{t('Approve requirements', 'চাহিদা অনুমোদন')}</Btn>
            <ActionForm label={t('Ask for more information', 'আরও তথ্য চান')} name="req-changes" fields={[field('note', 'What is needed', 'কী দরকার', 'textarea', { required: true })]} submit={async (v) => { await api(`/customers/${customerId}/requirements/review`, { action: 'request_changes', note: v.note }); reload(); }} />
          </div>}
          {d.versions.map((v: any) => <details key={v.version} style={{ marginTop: 10 }}><summary>v{v.version} · {when(v.submitted_at)} · {v.submitted_by_name}</summary>
            {REQ_SECTIONS.map((s) => { const rows = s.fields.filter((f) => v.data?.[s.key]?.[f.key]).map((f) => [t(f.label), String(v.data[s.key][f.key])] as [string, string]); return rows.length ? <div key={s.key}><h3>{t(s.title)}</h3><Facts items={rows} /></div> : null; })}</details>)}
        </>}
        {d.responses.length > 0 && <><h3>{t('Customer responses in the portal', 'Portal-এ গ্রাহকের উত্তর')}</h3><Table rows={d.responses} columns={[{ head: t('Document', 'Document'), cell: (x: any) => `${x.entity_type} #${x.entity_id}` }, { head: t('Decision', 'সিদ্ধান্ত'), cell: (x: any) => <Badge value={x.decision} tone={x.decision === 'approve' ? 'good' : 'warn'} /> }, { head: t('By', 'কে'), cell: (x: any) => `${x.account_name} (${x.account_email})` }, { head: t('When', 'কখন'), cell: (x: any) => when(x.created_at) }, { head: t('Note', 'নোট'), cell: (x: any) => x.note }]} /></>}
      </>}
      {tab === 'documents' && <Table rows={attachments} empty={t('No files.', 'কোনো file নেই।')} columns={[
        { head: t('File', 'File'), cell: (a: any) => <a href={`/api/attachments/${a.id}`}>{a.filename}</a> }, { head: t('Category', 'ধরন'), cell: (a: any) => <Badge value={a.category ?? 'other'} options={CATS} /> },
        { head: t('Visible to customer', 'গ্রাহক দেখতে পান'), cell: (a: any) => <Badge value={a.visibility === 'customer' ? t('Yes', 'হ্যাঁ') : t('Internal', 'ভেতরের')} tone={a.visibility === 'customer' ? 'good' : ''} /> },
        { head: '', cell: (a: any) => can('customers.edit') && <ActionForm label={a.visibility === 'customer' ? t('Change', 'বদলান') : t('Share', 'ভাগ করুন')} fields={[field('category', 'Category', 'ধরন', 'select', { options: CATS, required: true }), field('share', 'Visible to the customer', 'গ্রাহক দেখতে পাবেন', 'check')]} initial={{ category: a.category ?? 'other', share: a.visibility !== 'customer' }} submit={async (v) => { await api(`/attachments/${a.id}/share`, { category: v.category, visibility: v.share ? 'customer' : 'internal' }); onChange(); }} /> },
      ]} />}
      {tab === 'messages' && <>
        <Table rows={d.messages} empty={t('No messages yet.', 'এখনো message নেই।')} columns={[
          { head: t('When', 'কখন'), cell: (m: any) => when(m.created_at) }, { head: t('Message', 'Message'), cell: (m: any) => <>{t(labelOf(EVENTS, m.event))}<div className="muted">{m.subject}</div></> },
          { head: t('Channel', 'মাধ্যম'), cell: (m: any) => `${m.channel} → ${m.to}` }, { head: t('Status', 'অবস্থা'), cell: (m: any) => <><Badge value={m.status} options={DELIVERY_STATUS as any} tone={STATUS_TONE[m.status]} />{(m.reason || m.last_error) && <div className="muted">{m.reason || m.last_error}</div>}</> },
        ]} />
        {can('comms.manage') && <div className="actions"><ActionForm label={t('Send a message', 'Message পাঠান')} name="manual-send" note={t('Goes through the same consent, opt-out and test-mode rules.', 'একই সম্মতি, opt-out ও test-mode নিয়মে যায়।')} fields={[field('event', 'Message', 'Message', 'select', { options: EVENTS, required: true }), field('detail', 'Detail (optional)', 'বিস্তারিত (ঐচ্ছিক)'), field('date', 'Date text (optional)', 'তারিখ (ঐচ্ছিক)')]} submit={async (v) => { await api(`/customers/${customerId}/comms/send`, v); reload(); }} /></div>}
      </>}
    </Card>
  );
}

export function CommunicationCenter() {
  const t = useT();
  const [tab, setTab] = useState('status');
  return <Page title={t('Communication Center', 'যোগাযোগ কেন্দ্র')} sub={t('Customer emails and WhatsApp messages created by business events. Nothing is marked sent unless a provider accepted it.', 'ব্যবসার ঘটনা থেকে তৈরি গ্রাহকের email ও WhatsApp। Provider গ্রহণ না করলে কিছুই “পাঠানো” দেখায় না।')}>
    <Tabs active={tab} onChange={setTab} tabs={[['status', t('Connections', 'সংযোগ')], ['outbox', t('Message log', 'Message log')], ['templates', t('Templates & rules', 'Template ও নিয়ম')], ['meta', t('WhatsApp approval', 'WhatsApp অনুমোদন')]]} />
    {tab === 'status' ? <Status /> : tab === 'outbox' ? <Outbox /> : tab === 'templates' ? <Templates /> : <MetaTemplates />}
  </Page>;
}
const STATE: Record<string, [L, string]> = { connected: [['Connected', 'যুক্ত'], 'good'], untested: [['Not tested yet', 'এখনো test হয়নি'], 'warn'], error: [['Connection failed', 'সংযোগ ব্যর্থ'], 'bad'], not_configured: [['Not configured', 'যুক্ত নয়'], ''] };
function Connection({ id, title, s, facts, missing, children, reload }: { id: string; title: string; s: any; facts: [string, ReactNode][]; missing: string; children?: ReactNode; reload(): void }) {
  const t = useT();
  const [label, tone] = STATE[s.state];
  return <Card title={title} actions={<span data-testid={`state-${id}`}><Badge value={t(label)} tone={tone} /></span>}>
    {s.state === 'not_configured' && <p className="muted">{t('Set on the server', 'Server-এ দিন')}: {missing}</p>}
    {s.error && <div className="alert bad" role="alert">{s.error}</div>}
    <Facts items={[...facts, [t('Last successful test', 'শেষ সফল test'), when(s.last_ok_at)], [t('Last test', 'শেষ test'), when(s.checked_at)]]} />
    {children}
    {s.configured && <div className="actions"><Btn onClick={async () => { await api(`/comms/providers/${id}/test`, {}); reload(); }}>{t('Test connection', 'সংযোগ test করুন')}</Btn></div>}
  </Card>;
}
function Status() {
  const t = useT();
  const { data: s, error, reload } = useLoad('/comms/status');
  if (!s) return <Loading error={error} />;
  const set = (k: string) => async (v: boolean) => { await api('/payments/settings', { [k]: v }, 'PUT'); reload(); };
  const ready = (ok: boolean) => (ok ? t('Ready', 'প্রস্তুত') : t('Secret not set', 'Secret দেওয়া নেই'));
  return <>
    <div className={`alert ${s.test_mode ? 'warn' : 'good'}`} role="status">{s.test_mode ? t(`TEST MODE: only ${s.test_recipients} listed test recipient(s) receive messages. Set COMMS_TEST_MODE=false on the server to send to customers.`, `TEST MODE: শুধু ${s.test_recipients}টি test ঠিকানায় message যায়। গ্রাহককে পাঠাতে server-এ COMMS_TEST_MODE=false দিন।`) : t('Live: real customers receive messages.', 'Live: আসল গ্রাহকরা message পান।')}</div>
    <div className="cols">
      <Connection id="phonepe" title="PhonePe" s={s.phonepe} reload={reload} missing="PHONEPE_CLIENT_ID, PHONEPE_CLIENT_SECRET, PHONEPE_CLIENT_VERSION, PHONEPE_ENV" facts={[[t('Environment', 'Environment'), s.phonepe.environment === 'production' ? t('Live (real money)', 'Live (আসল টাকা)') : t('Sandbox (test)', 'Sandbox (test)')], ['Webhook', ready(s.phonepe.webhook_secret)], ['Webhook URL', s.phonepe.webhook_url]]}>
        {s.phonepe.configured && s.phonepe.problem && <div className="alert warn">{s.phonepe.problem}</div>}</Connection>
      <Connection id="email" title={t('Email (SMTP)', 'Email (SMTP)')} s={s.email} reload={reload} missing="SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM" facts={[['Server', s.email.host], [t('Sender', 'প্রেরক'), s.email.from]]}>
        <Switch name="email" on={s.settings.email_enabled} label={t('Email sending', 'Email পাঠানো')} sub={t('Messages created while this is off are skipped.', 'বন্ধ থাকলে তৈরি হওয়া message পাঠানো হয় না।')} onChange={set('email_enabled')} /></Connection>
      <Connection id="whatsapp" title="WhatsApp Cloud API" s={s.whatsapp} reload={reload} missing="WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID" facts={[[t('Number', 'নম্বর'), s.whatsapp.info ?? s.whatsapp.phone_number_id], [t('Delivery receipts', 'পৌঁছানোর খবর'), ready(s.whatsapp.webhook_secret)], ['Webhook URL', s.whatsapp.webhook_url]]}>
        <Switch name="whatsapp" on={s.settings.whatsapp_enabled} label={t('WhatsApp sending', 'WhatsApp পাঠানো')} sub={t('Messages created while this is off are skipped.', 'বন্ধ থাকলে তৈরি হওয়া message পাঠানো হয় না।')} onChange={set('whatsapp_enabled')} /></Connection>
    </div>
    <div className="stats">{Object.entries(s.counts).map(([k, n]) => <div className="stat" key={k}><b>{String(n)}</b><span>{t(labelOf(DELIVERY_STATUS as any, k))}</span></div>)}</div>
    <Card title={t('Last results', 'শেষ ফলাফল')}><Facts items={[[t('Last sent', 'শেষ পাঠানো'), s.last_sent ? `${s.last_sent.channel} · ${when(s.last_sent.sent_at)}` : '—'], [t('Last failure', 'শেষ ব্যর্থতা'), s.last_failed ? `${s.last_failed.channel} · ${s.last_failed.last_error}` : '—']]} /></Card>
    <Card title={t('Send a test message', 'Test message পাঠান')}><ActionForm label={t('Send test', 'Test পাঠান')} name="comms-test" note={t('Only to an address listed in COMMS_TEST_RECIPIENTS. Never to customers.', 'শুধু COMMS_TEST_RECIPIENTS-এ থাকা ঠিকানায়। কখনো গ্রাহককে নয়।')} fields={[field('channel', 'Channel', 'মাধ্যম', 'select', { options: [['email', ['Email', 'Email']], ['whatsapp', ['WhatsApp', 'WhatsApp']]], required: true }), field('to', 'Test email or WhatsApp number (e.g. 9198xxxxxxxx)', 'Test email বা WhatsApp নম্বর', 'text', { required: true })]} submit={async (v) => { await api('/comms/test', v); reload(); }} /></Card>
  </>;
}
const canRetry = (m: any) => ['failed', 'retry', 'not_configured'].includes(m.status) || (m.status === 'skipped' && ['disabled', 'test_mode'].includes(m.skip_code));
function Outbox() {
  const t = useT();
  const { can } = useMe();
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { const timer = setTimeout(() => { setSearch(text.trim()); setPage(1); }, 350); return () => clearTimeout(timer); }, [text]);
  const { data, error, reload } = useLoad(`/comms/outbox?page=${page}${status ? `&status=${status}` : ''}${channel ? `&channel=${channel}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`, { keepPrevious: true });
  return <Card>
    <div className="grid" role="search">
      <input type="search" data-testid="outbox-search" aria-label={t('Search', 'খুঁজুন')} placeholder={t('Customer, email, phone or order ID', 'গ্রাহক, email, phone বা order ID')} value={text} onChange={(e) => setText(e.target.value)} />
      <select aria-label={t('Status', 'অবস্থা')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">{t('All statuses', 'সব অবস্থা')}</option>{DELIVERY_STATUS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
      <select aria-label={t('Channel', 'মাধ্যম')} value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1); }}><option value="">{t('Email and WhatsApp', 'Email ও WhatsApp')}</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option></select>
    </div>
    {!data ? <Loading error={error} /> : <>
      <Table rows={data.rows} empty={t('No messages.', 'কোনো message নেই।')} columns={[
        { head: t('When', 'কখন'), cell: (m: any) => when(m.created_at) }, { head: t('Customer', 'গ্রাহক'), cell: (m: any) => m.restaurant_name ? <Link to={`/customers/${m.customer_id}`}>{m.restaurant_name}</Link> : (m.event === 'test' ? 'TEST' : '—') },
        { head: t('Message', 'Message'), cell: (m: any) => <>{t(labelOf(EVENTS, m.event))}<div className="muted">{m.subject}</div>{m.order_number && (can('payments.view') ? <Link to={`/payments/${m.order_id}`}>{m.order_number}</Link> : m.order_number)}</> }, { head: t('To', 'কাকে'), cell: (m: any) => `${m.channel}: ${m.to || '—'}` },
        { head: t('Status', 'অবস্থা'), cell: (m: any) => <><Badge value={m.status} options={DELIVERY_STATUS as any} tone={STATUS_TONE[m.status]} /><div className="muted">{m.attempts ? `${m.attempts}× ` : ''}{m.reason || m.last_error || ''}{m.read_at ? t(` read ${when(m.read_at)}`, ` পড়েছেন ${when(m.read_at)}`) : m.delivered_at ? t(` delivered ${when(m.delivered_at)}`, ` পৌঁছেছে ${when(m.delivered_at)}`) : ''}</div></> },
        { head: '', cell: (m: any) => canRetry(m) && <Btn onClick={async () => { if (/may have been delivered/.test(m.last_error ?? '') && !window.confirm(t('This message may already have arrived. Send it again anyway?', 'এই message হয়তো আগেই পৌঁছেছে। তবুও আবার পাঠাবেন?'))) return; await api(`/comms/outbox/${m.id}/retry`, {}); reload(); }}>{t('Retry', 'আবার')}</Btn> },
      ]} />
      <div className="actions"><button type="button" aria-label={t('Previous page', 'আগের page')} disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button><span>{page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><button type="button" aria-label={t('Next page', 'পরের page')} disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>→</button></div>
    </>}
  </Card>;
}
function Preview({ event, onClose }: { event: string; onClose(): void }) {
  const t = useT();
  const { lang } = usePrefs();
  const [l, setL] = useState<'en' | 'bn'>(lang);
  const [p, setP] = useState<any>(null);
  const { error, run } = useAction();
  useEffect(() => { run(async () => setP(await api(`/comms/templates/${event}/preview`, { lang: l }))); }, [event, l]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Card title={t('Preview with sample details', 'নমুনা তথ্য দিয়ে preview')} actions={<div className="actions"><div className="seg" role="group" aria-label={t('Language', 'ভাষা')}><button type="button" aria-pressed={l === 'en'} onClick={() => setL('en')}>EN</button><button type="button" aria-pressed={l === 'bn'} onClick={() => setL('bn')}>বাংলা</button></div><button type="button" onClick={onClose}>{t('Close', 'বন্ধ')}</button></div>}>
    <ErrorBox error={error} />
    {p && <div className="cols"><div><h3>Email: {p.subject}</h3><iframe title={t('Email preview', 'Email preview')} sandbox="" srcDoc={p.html} className="mailframe" /></div>
      <div><h3>WhatsApp{p.whatsapp && `: ${p.whatsapp.template}`}</h3>{p.whatsapp ? <div className="wabubble pre">{p.whatsapp.text}</div> : <p className="muted">{t('This event has no WhatsApp template.', 'এই ঘটনার WhatsApp template নেই।')}</p>}</div></div>}
  </Card>;
}
function Templates() {
  const t = useT();
  const [open, setOpen] = useState('');
  const { data, error, reload } = useLoad<any[]>('/comms/templates');
  if (!data) return <Loading error={error} />;
  return <>{open && <Preview event={open} onClose={() => setOpen('')} />}<Card>
    <Table rows={data.map((e) => ({ ...e, id: e.key }))} columns={[
      { head: t('Event', 'ঘটনা'), cell: (e: any) => <>{t(e.title)}<div className="muted">{e.override?.subject_en || e.subject[0]}</div></> },
      { head: t('Channels', 'মাধ্যম'), cell: (e: any) => e.rule?.enabled === false ? <Badge value={t('Off', 'বন্ধ')} tone="bad" /> : (e.rule?.channels ?? e.channels).join(', ') },
      { head: t('WhatsApp template', 'WhatsApp template'), cell: (e: any) => e.wa ?? '—' },
      { head: '', cell: (e: any) => <div className="actions">
        <button type="button" data-testid={`preview-${e.key}`} onClick={() => { setOpen(e.key); window.scrollTo(0, 0); }}>{t('Preview', 'Preview')}</button>
        <ActionForm label={t('Edit text', 'লেখা বদলান')} fields={[field('subject_en', 'Subject (English)', 'বিষয় (English)'), field('subject_bn', 'Subject (Bengali)', 'বিষয় (বাংলা)'), field('body_en', 'Message (English)', 'Message (English)', 'textarea'), field('body_bn', 'Message (Bengali)', 'Message (বাংলা)', 'textarea')]}
          note={t('Placeholders: {name} {business} {project} {detail} {reference} {amount} {date} {link}, and for purchases {product} {transaction}. Leave empty to use the default. WhatsApp purchase text is fixed by the template approved at Meta.', 'Placeholder: {name} {business} {project} {detail} {reference} {amount} {date} {link}, আর কেনাকাটায় {product} {transaction}। খালি রাখলে default। WhatsApp-এর কেনাকাটার লেখা Meta-তে অনুমোদিত template-এ স্থির।')}
          initial={{ subject_en: e.override?.subject_en ?? e.subject[0], subject_bn: e.override?.subject_bn ?? e.subject[1], body_en: e.override?.body_en ?? e.body[0], body_bn: e.override?.body_bn ?? e.body[1] }}
          submit={async (v) => { await api(`/comms/templates/${e.key}`, v, 'PUT'); reload(); }} />
        <ActionForm label={t('Channels', 'মাধ্যম')} fields={[field('enabled', 'Automation on', 'চালু', 'check'), field('email', 'Email', 'Email', 'check'), field('whatsapp', 'WhatsApp', 'WhatsApp', 'check'), field('portal', 'Portal notification', 'Portal notification', 'check')]}
          initial={{ enabled: e.rule?.enabled !== false, ...Object.fromEntries((e.rule?.channels ?? e.channels).map((c: string) => [c, true])) }}
          submit={async (v) => { await api(`/comms/rules/${e.key}`, { enabled: !!v.enabled, channels: ['email', 'whatsapp', 'portal'].filter((c) => v[c]) }, 'PUT'); reload(); }} />
      </div> },
    ]} />
  </Card></>;
}
/** WhatsApp only sends templates that Meta has approved. This shows which ones are approved and can submit the purchase one. */
function MetaTemplates() {
  const t = useT();
  const [results, setResults] = useState<any[] | null>(null);
  const { data, error, reload } = useLoad('/comms/whatsapp-templates');
  if (!data) return <Loading error={error} />;
  return <>
    <Card title={t('Templates registered at Meta', 'Meta-তে নিবন্ধিত template')}>
      <p className="muted">{t('A message fails until its template is approved in that language. General templates need two body variables: {{1}} the customer’s name and {{2}} the message.', 'ওই ভাষায় template অনুমোদিত না হলে message যায় না। সাধারণ template-এ দুটি variable লাগে: {{1}} গ্রাহকের নাম, {{2}} message।')}</p>
      {!data.available && <div className="alert warn">{data.reason}</div>}
      <Table rows={data.needed.map((n: any) => ({ ...n, id: n.name }))} columns={[{ head: t('Template', 'Template'), cell: (n: any) => n.name }, { head: t('Variables', 'Variable'), num: true, cell: (n: any) => n.variables }, { head: t('At Meta', 'Meta-তে'), cell: (n: any) => !data.available ? t('Unknown', 'জানা নেই') : n.versions.length ? n.versions.map((v: any) => <span key={v.language}><Badge value={`${v.language}: ${v.status}`} tone={v.status === 'APPROVED' ? 'good' : v.status === 'REJECTED' ? 'bad' : 'warn'} /> </span>) : <Badge value={t('Missing', 'নেই')} tone="bad" /> }]} />
    </Card>
    <Card title={t('Purchase confirmation template', 'কেনাকাটার নিশ্চিতকরণ template')}>
      <div className="cols">{data.purchase.body.map((text: string, i: number) => <div key={i}><h3>{i ? 'বাংলা' : 'English'}</h3><div className="wabubble pre">{text}</div></div>)}</div>
      {results && <div className="alert info" role="status">{results.map((r) => <div key={r.language}>{r.language}: {r.status}</div>)}</div>}
      <div className="actions"><Btn kind="primary" disabled={!data.available} onClick={async () => { if (!window.confirm(t(`Send “${data.purchase.name}” to Meta for approval in English and Bengali?`, `“${data.purchase.name}” ইংরেজি ও বাংলায় অনুমোদনের জন্য Meta-তে পাঠাবেন?`))) return; setResults((await api('/comms/whatsapp-templates/submit', {})).results); reload(); }}>{t('Submit to Meta for approval', 'অনুমোদনের জন্য Meta-তে পাঠান')}</Btn></div>
    </Card>
  </>;
}

const KINDS: Opt[] = [['manual', ['User manual (PDF)', 'User manual (PDF)']], ['requirements', ['Requirement summary', 'চাহিদার সারাংশ']], ['uat', ['UAT checklist', 'UAT checklist']], ['handover', ['Handover checklist (internal)', 'Handover checklist (ভেতরের)']], ['completion', ['Completion report', 'সমাপ্তির report']]];
export function ProjectDocsCard({ projectId, links }: { projectId: number; links?: { label: string; url: string }[] }) {
  const t = useT();
  const { can } = useMe();
  const { data, reload } = useLoad<any[]>(`/projects/${projectId}/documents`);
  const manage = can('delivery.manage', 'project.manage');
  return <Card title={<>📄 {t('Customer documents and links', 'গ্রাহকের document ও link')}</>}>
    <p className="muted">{t('Generated from the approved scope and delivery records. Features outside the scope are left out. No passwords are ever included.', 'অনুমোদিত পরিধি ও delivery-র তথ্য থেকে তৈরি। পরিধির বাইরের feature বাদ। কখনো password থাকে না।')}</p>
    {manage && <div className="actions">
      <ActionForm label={t('Generate PDF', 'PDF তৈরি')} kind="primary" name="gen-doc" fields={[field('kind', 'Document', 'Document', 'select', { options: KINDS, required: true }), field('lang', 'Language', 'ভাষা', 'select', { options: [['en', ['English', 'English']], ['bn', ['বাংলা', 'বাংলা']]], required: true })]} initial={{ kind: 'manual', lang: 'en' }} submit={async (v) => { await api(`/projects/${projectId}/documents`, v); reload(); }} />
      <ActionForm label={t('Project links', 'Project link')} name="links" note={t('Website, admin panel or demo addresses shown to the customer. Never include passwords.', 'গ্রাহককে দেখানো website, admin panel বা demo-র ঠিকানা। Password দেবেন না।')}
        fields={[0, 1, 2].flatMap((i) => [field(`label${i}`, `Link ${i + 1} name`, `Link ${i + 1}-এর নাম`), field(`url${i}`, `Link ${i + 1} URL`, `Link ${i + 1} URL`, 'url')])}
        initial={Object.fromEntries((links ?? []).flatMap((l, i) => [[`label${i}`, l.label], [`url${i}`, l.url]]))}
        submit={async (v) => { await api(`/projects/${projectId}/links`, { links: [0, 1, 2].filter((i) => v[`url${i}`]).map((i) => ({ label: v[`label${i}`] || 'Link', url: v[`url${i}`] })) }, 'PUT'); reload(); }} />
    </div>}
    <Table rows={data ?? []} empty={t('Nothing generated yet.', 'এখনো কিছু তৈরি হয়নি।')} columns={[
      { head: t('File', 'File'), cell: (a: any) => <a href={`/api/attachments/${a.id}`}>{a.filename}</a> }, { head: 'Version', cell: (a: any) => `v${a.version} · ${a.lang}` },
      { head: t('Customer can see', 'গ্রাহক দেখতে পান'), cell: (a: any) => <Badge value={a.visibility === 'customer' ? t('Yes', 'হ্যাঁ') : t('Internal', 'ভেতরের')} tone={a.visibility === 'customer' ? 'good' : ''} /> },
      { head: t('Created', 'তৈরি'), cell: (a: any) => when(a.uploaded_at) },
    ]} />
  </Card>;
}
