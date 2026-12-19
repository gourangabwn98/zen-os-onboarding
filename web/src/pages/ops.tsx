/** Approval inbox, support tickets and notifications. */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ActionForm, Badge, Btn, Card, Facts, Loading, Page, Table, api, day, field, useLoad, useMe, useT, usePrefs, when } from '../ui';
import { APPROVAL_TYPES, PRIORITY, TICKET_CATEGORY, TICKET_STATUS, labelOf } from '../../../shared/core';

const target = (a: any) => (a.entity_type === 'crd' ? `/crds/${a.entity_id}` : a.entity_type === 'quotation' ? `/quotations/${a.entity_id}` : a.entity_type === 'project' ? `/projects/${a.entity_id}` : a.entity_type === 'invoice' ? `/invoices/${a.entity_id}` : `/customers/${a.customer_id}`);

export function Approvals() {
  const t = useT();
  const [status, setStatus] = useState('pending');
  const { data, error, reload } = useLoad<any[]>(`/approvals?status=${status}`, { cache: true });
  return (
    <Page title={t('Approvals', 'অনুমোদন')} sub={t('No gate can be skipped. You cannot approve your own request.', 'কোনো ধাপ বাদ দেওয়া যায় না। নিজের অনুরোধ নিজে অনুমোদন করা যায় না।')}>
      <div className="actions" style={{ marginBottom: 10 }}><div className="seg">{[['pending', t('Waiting', 'অপেক্ষায়')], ['approved', t('Approved', 'অনুমোদিত')], ['rejected', t('Rejected', 'বাতিল')]].map(([k, l]) => <button type="button" key={k} aria-pressed={status === k} onClick={() => setStatus(k)}>{l}</button>)}</div></div>
      {!data ? <Loading error={error} /> : data.length === 0 ? <Card><p className="empty">{t('Nothing here.', 'এখানে কিছু নেই।')}</p></Card> : data.map((a) => (
        <Card key={a.id} title={t(labelOf(APPROVAL_TYPES, a.type))} actions={<Link to={target(a)}>{t('Open record', 'Record খুলুন')} →</Link>}>
          <p><b>{a.title}</b></p>
          <p className="muted">{a.restaurant_name} · {t('requested by', 'অনুরোধ করেছেন')} {a.requested_by_name} · {when(a.requested_at)}</p>
          {a.attachment_id && <p><a href={`/api/attachments/${a.attachment_id}`}>{t('Supporting document', 'সহায়ক document')}</a></p>}
          {a.decision !== 'pending' && <p><Badge value={a.decision} /> {a.decided_by_name} · {when(a.decided_at)} {a.comments}</p>}
          {a.can_decide && <div className="actions">
            <ActionForm kind="primary" name={`approve-${a.type}`} label={t('Approve', 'অনুমোদন করুন')} fields={[field('comments', 'Comments', 'মন্তব্য', 'textarea')]} submit={async (v) => { await api(`/approvals/${a.id}/decide`, { ...v, decision: 'approved' }); reload(); }} />
            <ActionForm kind="danger" label={t('Reject', 'বাতিল করুন')} fields={[field('comments', 'Why', 'কেন', 'textarea', { required: true })]} submit={async (v) => { await api(`/approvals/${a.id}/decide`, { ...v, decision: 'rejected' }); reload(); }} />
          </div>}
          {a.decision === 'pending' && !a.can_decide && <p className="alert warn">{t('Waiting for an authorised approver.', 'অনুমোদনকারীর অপেক্ষায়।')}</p>}
        </Card>
      ))}
    </Page>
  );
}

export function Tickets() {
  const t = useT();
  const { data, error } = useLoad<any[]>('/tickets', { cache: true });
  return (
    <Page title={t('Support tickets', 'Support ticket')} sub={t('Create a ticket from the customer page.', 'গ্রাহকের page থেকে ticket বানান।')}>
      <Card>{!data ? <Loading error={error} /> : <Table rows={data} to={(x) => `/tickets/${x.id}`} columns={[{ head: t('Title', 'শিরোনাম'), cell: (x) => `#${x.id} ${x.title}` }, { head: t('Customer', 'গ্রাহক'), cell: (x) => x.restaurant_name }, { head: t('Priority', 'গুরুত্ব'), cell: (x) => <Badge value={x.priority} options={PRIORITY} /> }, { head: t('Status', 'অবস্থা'), cell: (x) => <Badge value={x.status} options={TICKET_STATUS} /> }, { head: t('Assigned', 'দায়িত্বে'), cell: (x) => x.assigned_name }, { head: t('Due', 'তারিখ'), cell: (x) => day(x.due_date) }]} />}</Card>
    </Page>
  );
}

export function Ticket() {
  const t = useT();
  const { id } = useParams();
  const { can, options } = useMe();
  const { data: d, error, reload } = useLoad(`/tickets/${id}`);
  if (!d) return <Loading error={error} />;
  return (
    <Page title={`#${d.id} ${d.title}`} sub={<><Link to={`/customers/${d.customer_id}`}>{d.restaurant_name}</Link> · <Badge value={d.status} options={TICKET_STATUS} /> <Badge value={d.priority} options={PRIORITY} /></>}>
      <Card>
        <p className="pre">{d.description}</p>
        <Facts items={[[t('Category', 'ধরন'), t(labelOf(TICKET_CATEGORY, d.category))], [t('Assigned to', 'দায়িত্বে'), d.assigned_name], [t('Created', 'তৈরি'), when(d.created_at)], [t('Due', 'তারিখ'), day(d.due_date)], [t('Resolution', 'সমাধান'), d.resolution], [t('Customer feedback', 'গ্রাহকের মতামত'), d.customer_feedback], ['Rating', d.rating && `${d.rating}/5`]]} />
        {can('ticket.manage') && d.status !== 'closed' && <div className="actions"><ActionForm label={t('Update ticket', 'Ticket update')} fields={[field('status', 'Move to', 'কোন ধাপে', 'select', { options: TICKET_STATUS.filter((o) => d.next.includes(o[0])) }), field('assigned_to', 'Assign to', 'কাকে দেবেন', 'select', { options: options() }), field('resolution', 'Resolution', 'সমাধান', 'textarea', { showIf: { key: 'status', in: ['resolved'] } }), field('customer_feedback', 'Customer feedback', 'গ্রাহকের মতামত', 'textarea'), field('rating', 'Rating (1-5)', 'Rating (১-৫)', 'number')]} submit={async (v) => { await api(`/tickets/${d.id}`, v, 'PATCH'); reload(); }} /></div>}
      </Card>
      {d.similar.length > 0 && <Card title={t('Recurring: same category for this customer', 'বারবার: এই গ্রাহকের একই ধরনের সমস্যা')}><Table rows={d.similar} to={(x: any) => `/tickets/${x.id}`} columns={[{ head: t('Title', 'শিরোনাম'), cell: (x: any) => x.title }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <Badge value={x.status} options={TICKET_STATUS} /> }]} /></Card>}
      <Card title={t('History', 'ইতিহাস')}><ul className="timeline">{d.history.map((h: any, i: number) => <li key={i}>{h.action}{h.detail?.status && ` → ${t(labelOf(TICKET_STATUS, h.detail.status))}`}<div className="muted">{h.user_name} · {when(h.created_at)}</div></li>)}</ul></Card>
    </Page>
  );
}

export function Notifications({ onRead }: { onRead(): void }) {
  const t = useT();
  const { lang } = usePrefs();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad('/notifications', { cache: true });
  const read = async (id?: number) => { await api('/notifications/read', id ? { id } : {}); reload(); onRead(); };
  return (
    <Page title={t('Notifications', 'Notification')} actions={data?.unread > 0 && <Btn onClick={() => read()}>{t('Mark all read', 'সব পড়া হয়েছে')}</Btn>} sub={t('Staff notifications are shown inside the app only. Customer email and WhatsApp are in the Communication Center.', 'কর্মীদের notification শুধু app-এর ভেতরে দেখা যায়। গ্রাহকের email ও WhatsApp যোগাযোগ কেন্দ্রে।')}>
      <Card>{!data ? <Loading error={error} /> : <Table rows={data.rows} columns={[
        { head: t('Message', 'বার্তা'), cell: (n: any) => <a href={n.link} onClick={(e) => { e.preventDefault(); read(n.id); navigate(n.link); }} style={{ fontWeight: n.read_at ? 400 : 700 }}>{lang === 'bn' ? n.message_bn : n.message_en}</a> },
        { head: t('When', 'কখন'), cell: (n: any) => when(n.created_at) },
      ]} />}</Card>
    </Page>
  );
}
