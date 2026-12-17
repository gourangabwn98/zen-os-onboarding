/** Admin: Customer Portal management (per customer), Communication Center, and project documents/links. */
import { useState } from 'react';
import { ActionForm, Badge, Btn, Card, Facts, Loading, Page, Table, Tabs, api, day, field, useLoad, useMe, useT, when } from '../ui';
import { COMM_EVENTS, DELIVERY_STATUS } from '../../../shared/comms';
import { REQ_SECTIONS, REQ_STATUS } from '../../../shared/customerreq';
import { DOC_CATEGORIES } from '../../../shared/customerportal';
import { labelOf, type Opt } from '../../../shared/core';

const STATUS_TONE: Record<string, string> = { sent: 'good', delivered: 'good', failed: 'bad', retry: 'warn', pending: 'warn', processing: 'warn', not_configured: 'warn', skipped: '' };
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
    <Tabs active={tab} onChange={setTab} tabs={[['status', t('Providers', 'Provider')], ['outbox', t('Message log', 'Message log')], ['templates', t('Templates & rules', 'Template ও নিয়ম')]]} />
    {tab === 'status' ? <Status /> : tab === 'outbox' ? <Outbox /> : <Templates />}
  </Page>;
}
function Status() {
  const t = useT();
  const { data: s, error, reload } = useLoad('/comms/status');
  if (!s) return <Loading error={error} />;
  const tile = (ok: boolean, title: string, sub: string) => <div className="stat"><b>{ok ? '✅' : '⚠️'} {title}</b><span>{sub}</span></div>;
  return <>
    <div className="stats">
      {tile(s.email.configured, t('Email (SMTP)', 'Email (SMTP)'), s.email.configured ? `${s.email.from} via ${s.email.host}` : t('Not configured: set SMTP_HOST, SMTP_FROM…', 'যুক্ত নয়: SMTP_HOST, SMTP_FROM… দিন'))}
      {tile(s.whatsapp.configured, 'WhatsApp Cloud API', s.whatsapp.configured ? `Phone number ID ${s.whatsapp.phone_number_id}` : t('Not configured: set WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID', 'যুক্ত নয়: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID দিন'))}
      {tile(!s.test_mode, t('Live sending', 'আসল পাঠানো'), s.test_mode ? t(`TEST MODE: only ${s.test_recipients} listed test recipient(s) receive messages`, `TEST MODE: শুধু ${s.test_recipients}টি test ঠিকানায় যায়`) : t('Real customers receive messages', 'আসল গ্রাহকরা message পান'))}
      {tile(s.whatsapp.webhook_secret, t('Delivery receipts', 'পৌঁছানোর খবর'), s.whatsapp.webhook_secret ? '/webhooks/whatsapp' : t('Set WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET ও WHATSAPP_VERIFY_TOKEN দিন'))}
    </div>
    <div className="stats">{Object.entries(s.counts).map(([k, n]) => <div className="stat" key={k}><b>{String(n)}</b><span>{t(labelOf(DELIVERY_STATUS as any, k))}</span></div>)}</div>
    <Card title={t('Last results', 'শেষ ফলাফল')}><Facts items={[[t('Last sent', 'শেষ পাঠানো'), s.last_sent ? `${s.last_sent.channel} · ${when(s.last_sent.sent_at)}` : '—'], [t('Last failure', 'শেষ ব্যর্থতা'), s.last_failed ? `${s.last_failed.channel} · ${s.last_failed.last_error}` : '—']]} /></Card>
    <Card title={t('Send a test message', 'Test message পাঠান')}><ActionForm label={t('Send test', 'Test পাঠান')} name="comms-test" note={t('Only to an address listed in COMMS_TEST_RECIPIENTS. Never to customers.', 'শুধু COMMS_TEST_RECIPIENTS-এ থাকা ঠিকানায়। কখনো গ্রাহককে নয়।')} fields={[field('channel', 'Channel', 'মাধ্যম', 'select', { options: [['email', ['Email', 'Email']], ['whatsapp', ['WhatsApp', 'WhatsApp']]], required: true }), field('to', 'Test email or WhatsApp number (e.g. 9198xxxxxxxx)', 'Test email বা WhatsApp নম্বর', 'text', { required: true })]} submit={async (v) => { await api('/comms/test', v); reload(); }} /></Card>
  </>;
}
function Outbox() {
  const t = useT();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad(`/comms/outbox?page=${page}${status ? `&status=${status}` : ''}`);
  return <Card>
    <select aria-label={t('Status', 'অবস্থা')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} style={{ maxWidth: 300 }}><option value="">{t('All statuses', 'সব অবস্থা')}</option>{DELIVERY_STATUS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
    {!data ? <Loading error={error} /> : <>
      <Table rows={data.rows} empty={t('No messages.', 'কোনো message নেই।')} columns={[
        { head: t('When', 'কখন'), cell: (m: any) => when(m.created_at) }, { head: t('Customer', 'গ্রাহক'), cell: (m: any) => m.restaurant_name ?? (m.test ? 'TEST' : '—') },
        { head: t('Message', 'Message'), cell: (m: any) => <>{t(labelOf(EVENTS, m.event))}<div className="muted">{m.subject}</div></> }, { head: t('To', 'কাকে'), cell: (m: any) => `${m.channel}: ${m.to}` },
        { head: t('Status', 'অবস্থা'), cell: (m: any) => <><Badge value={m.status} options={DELIVERY_STATUS as any} tone={STATUS_TONE[m.status]} /><div className="muted">{m.attempts ? `${m.attempts}× ` : ''}{m.reason || m.last_error || ''}</div></> },
        { head: '', cell: (m: any) => ['failed', 'retry', 'not_configured'].includes(m.status) && <Btn onClick={async () => { await api(`/comms/outbox/${m.id}/retry`, {}); reload(); }}>{t('Retry', 'আবার')}</Btn> },
      ]} />
      <div className="actions"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button><span>{page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><button type="button" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>→</button></div>
    </>}
  </Card>;
}
function Templates() {
  const t = useT();
  const { data, error, reload } = useLoad<any[]>('/comms/templates');
  if (!data) return <Loading error={error} />;
  return <Card>
    <Table rows={data.map((e) => ({ ...e, id: e.key }))} columns={[
      { head: t('Event', 'ঘটনা'), cell: (e: any) => <>{t(e.title)}<div className="muted">{e.override?.subject_en || e.subject[0]}</div></> },
      { head: t('Channels', 'মাধ্যম'), cell: (e: any) => e.rule?.enabled === false ? <Badge value={t('Off', 'বন্ধ')} tone="bad" /> : (e.rule?.channels ?? e.channels).join(', ') },
      { head: t('WhatsApp template', 'WhatsApp template'), cell: (e: any) => e.wa ?? '—' },
      { head: '', cell: (e: any) => <div className="actions">
        <ActionForm label={t('Edit text', 'লেখা বদলান')} fields={[field('subject_en', 'Subject (English)', 'বিষয় (English)'), field('subject_bn', 'Subject (Bengali)', 'বিষয় (বাংলা)'), field('body_en', 'Message (English)', 'Message (English)', 'textarea'), field('body_bn', 'Message (Bengali)', 'Message (বাংলা)', 'textarea')]}
          note={t('Placeholders: {name} {business} {project} {detail} {reference} {amount} {date} {link}. Leave empty to use the default.', 'Placeholder: {name} {business} {project} {detail} {reference} {amount} {date} {link}। খালি রাখলে default।')}
          initial={{ subject_en: e.override?.subject_en ?? e.subject[0], subject_bn: e.override?.subject_bn ?? e.subject[1], body_en: e.override?.body_en ?? e.body[0], body_bn: e.override?.body_bn ?? e.body[1] }}
          submit={async (v) => { await api(`/comms/templates/${e.key}`, v, 'PUT'); reload(); }} />
        <ActionForm label={t('Channels', 'মাধ্যম')} fields={[field('enabled', 'Automation on', 'চালু', 'check'), field('email', 'Email', 'Email', 'check'), field('whatsapp', 'WhatsApp', 'WhatsApp', 'check'), field('portal', 'Portal notification', 'Portal notification', 'check')]}
          initial={{ enabled: e.rule?.enabled !== false, ...Object.fromEntries((e.rule?.channels ?? e.channels).map((c: string) => [c, true])) }}
          submit={async (v) => { await api(`/comms/rules/${e.key}`, { enabled: !!v.enabled, channels: ['email', 'whatsapp', 'portal'].filter((c) => v[c]) }, 'PUT'); reload(); }} />
      </div> },
    ]} />
  </Card>;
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
