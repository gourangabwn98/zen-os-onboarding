/**
 * Customer workspace: the complete lifecycle of one authorised customer, from lead to after-sales support.
 * Data: GET /sp/customers/:id/workspace (404 for anyone who may not see the customer). Money details appear only when
 * the server sent them (the server decides by permission). The timeline lists persisted records only.
 */
import { useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import workflow from '../../../shared/workflow.json';
import { AGREEMENT_STATUS, BUSINESS_CATEGORIES, CRD_STATUS, FEASIBILITY, INTERESTED_SERVICES, LEAD_SOURCE, LEAD_STATUS, NEED, PROJECT_STAGES, QUOTE_STATUS, REQ_APPROVAL, TICKET_STATUS, labelOf } from '../../../shared/core';
import { OWNER_LABEL, STAGE_KEYS, STAGE_STATE_LABEL, STAGE_TITLES, type StageKey } from '../../../shared/lifecycle';
import { STAGE_GUIDE } from '../../../shared/playbook';
import { REVIEW_STATUS } from '../../../shared/salesportal';
import { ActionButton, FollowupSheet, HelpSheet, LogSheet, useStartVisit } from '../actions';
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Badge, Empty, ErrorBox, JourneyBar, Loading, Progress, day, useDue, useMe, when } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;
const TABS = [
  ['overview', 'home', L2('Overview', 'সারাংশ')], ['journey', 'map', L2('Journey', 'যাত্রা')], ['visits', 'pin', L2('Visits', 'Visit')], ['requirements', 'list', L2('Requirements', 'চাহিদা')],
  ['documents', 'folder', L2('Documents', 'Document')], ['proposals', 'file', L2('Proposals & Quotations', 'Proposal ও Quotation')], ['agreements', 'shield', L2('Agreements', 'Agreement')],
  ['payments', 'wallet', L2('Payments', 'Payment')], ['project', 'code', L2('Project', 'Project')], ['followups', 'calendar', L2('Follow-ups', 'Follow-up')],
  ['comms', 'chat', L2('Communication', 'যোগাযোগ')], ['support', 'life', L2('Support', 'Support')], ['timeline', 'clock', L2('Timeline', 'Timeline')],
] as const;
const tone = (s: string) => (['approved', 'accepted', 'completed', 'delivered', 'won', 'paid', 'sent', 'resolved', 'closed'].includes(s) ? 'good' : ['rejected', 'lost', 'expired', 'failed'].includes(s) ? 'bad' : ['pending', 'pending_approval', 'internal_review', 'feasibility_review', 'customer_review', 'negotiation', 'correction_requested', 'not_configured'].includes(s) ? 'warn' : 'brand');

export function Workspace() {
  const { tl } = useT();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const { data: d, error, reload } = useLoad(`/sp/customers/${id}/workspace`, { cache: true });
  const [sheet, setSheet] = useState<null | 'log' | 'help'>(null);
  const visit = useStartVisit();
  const me = useMe();
  if (!d) return <><Link to="/customers" className="back"><Icon name="left" size="sm" />{tl(L2('Back', 'ফিরুন'))}</Link>{error?.status === 404 ? <Empty icon="lock" title={tl(L2('Not found, or not assigned to you', 'পাওয়া যায়নি, অথবা আপনার দায়িত্বে নেই'))} /> : <Loading error={error} onRetry={reload} />}</>;
  const c = d.customer;
  const draft = d.visits.find((v: any) => v.status === 'draft' && v.employee_id === me.id);
  return (
    <>
      <Link to="/customers" className="back"><Icon name="left" size="sm" />{tl(L2('My customers', 'আমার গ্রাহক'))}</Link>
      <div className="wsgrid">
        <div>
          <section className="wshead">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div className="grow"><h1>{c.restaurant_name}</h1>
                <div className="hstack" style={{ flexWrap: 'wrap', marginTop: 6 }}>
                  <Badge value={c.status} options={LEAD_STATUS} tone={tone(c.status)} />
                  {c.is_customer && <span className="badge good">{tl(L2('Customer', 'গ্রাহক'))}</span>}
                  {c.business_category && <span className="badge">{tl(labelOf(BUSINESS_CATEGORIES, c.business_category))}</span>}
                </div>
              </div>
            </div>
            <div className="contact">
              {(c.contact_person || c.owner_name) && <span><Icon name="user" size="sm" />{c.contact_person || c.owner_name}</span>}
              {c.phone && <a href={`tel:${c.phone}`}><Icon name="phone" size="sm" />{c.phone}</a>}
              {c.email && <a href={`mailto:${c.email}`}><Icon name="mail" size="sm" />{c.email}</a>}
              {c.city && <span><Icon name="pin" size="sm" />{c.city}</span>}
            </div>
            <div className="row"><span className="small muted">{tl(L2('Journey', 'যাত্রা'))} · {tl(STAGE_TITLES[d.journey.current as StageKey])}</span><Progress percent={d.journey.percent} /><b className="small">{d.journey.percent}%</b></div>
            <JourneyBar journey={d.journey} />
            {!d.mine && <div className="alert warn"><Icon name="lock" /><span>{tl(L2('This customer is assigned to someone else. You can view it but not change it.', 'এই গ্রাহক অন্য কারো দায়িত্বে। দেখতে পারবেন, বদলাতে পারবেন না।'))}</span></div>}
            <div className="next" data-testid="next-action">
              <div className="eyebrow"><Icon name="spark" size="sm" />{tl(L2('Next recommended action', 'পরের প্রস্তাবিত কাজ'))} · {tl(OWNER_LABEL[d.action.owner as 'me'])}</div>
              <div className="t">{tl(d.action.title)}</div>
              <p className="small">{tl(d.action.why)}</p>
              <p className="small muted"><b>{tl(L2('How: ', 'কীভাবে: '))}</b>{tl(d.action.how)}</p>
              {d.action.blocked && <div className="tcard" style={{ margin: '8px 0', padding: 10, background: 'var(--warn-bg)', borderColor: 'var(--warn-line)' }}><Icon name="lock" size="sm" /><span className="small">{tl(d.action.blocked)}</span></div>}
              {d.mine && <ActionButton customerId={c.id} action={d.action} onDone={reload} big primary={d.action.owner === 'me'} phone={c.phone} />}
            </div>
            {d.mine && <div className="actions">
              {c.phone && <a className="button" href={`tel:${c.phone}`}><Icon name="phone" size="sm" />{tl(L2('Call', 'Call'))}</a>}
              <button type="button" onClick={() => setSheet('log')}><Icon name="chat" size="sm" />{tl(L2('Record conversation', 'কথোপকথন লিখুন'))}</button>
              <button type="button" disabled={visit.busy} onClick={() => visit.start(c.id)}><Icon name="map" size="sm" />{draft ? tl(L2('Continue visit', 'Visit চালিয়ে যান')) : tl(L2('Start visit', 'Visit শুরু'))}</button>
              <button type="button" onClick={() => setSheet('help')}><Icon name="life" size="sm" />{tl(L2('Ask Admin for help', 'Admin-এর সাহায্য চান'))}</button>
            </div>}
            <ErrorBox error={visit.error} />
          </section>

          <div className="wstabs"><div className="chips" role="tablist" aria-label={tl(L2('Customer sections', 'গ্রাহকের অংশ'))}>
            {TABS.map(([k, ic, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setParams(k === 'overview' ? {} : { tab: k }, { replace: true })}><Icon name={ic} size="sm" />{tl(l)}</button>)}
          </div></div>
          <TabBody tab={tab} d={d} reload={reload} />
        </div>
        <aside className="wsside">
          <StageGuideCard stage={d.journey.current} />
        </aside>
      </div>
      {sheet === 'log' && <LogSheet customerId={c.id} phone={c.phone} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
      {sheet === 'help' && <HelpSheet customerId={c.id} onClose={() => setSheet(null)} onDone={reload} />}
    </>
  );
}

/** WHAT TO DO / WHY / WHAT TO SAY / WHAT TO COLLECT / HOW TO COMPLETE for the current stage. */
export function StageGuideCard({ stage, open = true }: { stage: StageKey; open?: boolean }) {
  const { tl } = useT();
  const me = useMe();
  const g = STAGE_GUIDE[stage];
  const rows: [string, string, readonly [string, string], string?][] = [
    ['tasks', 'what', L2('What to do', 'কী করবেন'), ''], ['help', 'why', L2('Why it matters', 'কেন দরকার')], ['chat', 'say', L2('What to say', 'কী বলবেন'), 'say'],
    ['list', 'collect', L2('What to collect', 'কী নেবেন')], ['check', 'how', L2('How to complete', 'কীভাবে শেষ করবেন')], ['shield', 'approval', L2('Who approves', 'কে অনুমোদন দেন')],
  ];
  return (
    <details className="card" open={open}>
      <summary style={{ cursor: 'pointer', fontWeight: 750, minHeight: 40, display: 'flex', alignItems: 'center', gap: 8 }}><Icon name="book" size="sm" />{tl(L2('Guide for this stage', 'এই ধাপের নির্দেশিকা'))}: {tl(STAGE_TITLES[stage])}</summary>
      <div className="guide5">{rows.map(([ic, k, l, cls]) => <div key={k} className={cls}><div className="k"><Icon name={ic} size="sm" />{tl(l)}</div>{tl((g as any)[k]).replace('{me}', me.name.split(' ')[0])}</div>)}</div>
    </details>
  );
}

function Rows({ items, empty, render }: { items: any[] | null | undefined; empty: ReactNode; render(x: any): ReactNode }) {
  return items?.length ? <div className="card flat"><ul className="list">{items.map(render)}</ul></div> : <Empty icon="folder" title={empty} />;
}

function TabBody({ tab, d, reload }: { tab: string; d: any; reload(): void }) {
  const { tl } = useT();
  const due = useDue();
  const [fu, setFu] = useState<any>(null);
  const c = d.customer;
  const today = d.snapshot.today;
  switch (tab) {
    case 'journey': return <>
      <div className="card flat"><ul className="stagelist">{d.journey.stages.map((s: any, i: number) => (
        <li key={s.key} className={s.state === 'done' ? 'done' : s.state === 'current' ? 'cur' : s.state.startsWith('waiting') ? 'wait' : ''}>
          <span className="node">{s.done ? <Icon name="check" size="sm" /> : i + 1}</span>
          <div className="grow"><b>{tl(STAGE_TITLES[s.key as StageKey])}</b><div className="xs muted">{tl(STAGE_GUIDE[s.key as StageKey].what)}</div></div>
          <span className={`badge ${s.state === 'done' ? 'good' : s.state === 'current' ? 'brand' : s.state.startsWith('waiting') ? 'warn' : ''}`}>{tl(STAGE_STATE_LABEL[s.state as 'done'])}</span>
        </li>))}</ul></div>
      {STAGE_KEYS.filter((k) => k !== d.journey.current).length > 0 && <details className="card flat"><summary style={{ cursor: 'pointer', fontWeight: 700, minHeight: 40, display: 'flex', alignItems: 'center' }}>{tl(L2('Official 16-stage business process', 'অফিসিয়াল ১৬ ধাপের ব্যবসায়িক প্রক্রিয়া'))}</summary>
        <ul className="stagelist">{d.workflow.stages.map((s: any) => { const w = (workflow as any).stages[s.num - 1]; return (
          <li key={s.num} className={s.done ? 'done' : s.num === d.workflow.current ? 'cur' : ''}><span className="node">{s.done ? <Icon name="check" size="sm" /> : s.num}</span><div className="grow"><b>{tl([w.en, w.bn])}</b><div className="xs muted">{tl(w.what)}</div></div></li>); })}</ul>
        {d.workflow.open_approvals.length > 0 && <p className="small tone-warn"><Icon name="hourglass" size="sm" /> {tl(L2('Approvals pending: ', 'অনুমোদন বাকি: '))}{d.workflow.open_approvals.join(', ')}</p>}
      </details>}
    </>;
    case 'visits': return <Rows items={d.visits} empty={tl(L2('No visits yet', 'এখনো কোনো visit হয়নি'))} render={(v) => (
      <li key={v.id} className="item"><Link to={`/visits/${v.id}`}><b>{v.reference ?? tl(L2('Draft visit', 'খসড়া visit'))} · {v.employee_name}</b>
        <span className="muted small">{when(v.submitted_at ?? v.created_at)} · {v.progress.percent}%</span><Progress percent={v.progress.percent} />
        {v.review_note && <span className="small pre tone-warn">{v.review_note}</span>}</Link>
        {v.review_status !== 'not_submitted' && <Badge value={v.review_status} options={REVIEW_STATUS} tone={tone(v.review_status)} />}</li>)} />;
    case 'requirements': return <>
      <Rows items={d.requirements} empty={tl(L2('Requirements appear here after a visit is submitted', 'Visit জমা দেওয়ার পরে চাহিদা এখানে দেখাবে'))} render={(r) => (
        <li key={r.id} className="item col"><div className="row"><b>{r.code} · {r.title}</b><Badge value={r.approval_status} options={REQ_APPROVAL} tone={tone(r.approval_status)} /></div>
          <span className="xs muted">{tl(labelOf(NEED, r.need))}{r.priority ? ` · ${r.priority}` : ''} · {tl(L2('Feasibility', 'Feasibility'))}: {tl(labelOf(FEASIBILITY, r.feasibility))}</span></li>)} />
      {d.customer_responses.length > 0 && <><h3>{tl(L2('Customer responses (portal)', 'গ্রাহকের উত্তর (portal)'))}</h3><Rows items={d.customer_responses} empty="" render={(r) => <li key={r.id} className="item"><span>{r.entity_type} #{r.entity_id}{r.note ? ` — ${r.note}` : ''}</span><span className={`badge ${r.decision === 'approve' ? 'good' : 'warn'}`}>{r.decision}</span></li>} /></>}
    </>;
    case 'documents': return <Rows items={d.documents} empty={tl(L2('No documents yet', 'এখনো কোনো document নেই'))} render={(a) => (
      <li key={a.id} className="item"><a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer"><b><Icon name="file" size="sm" /> {a.filename}</b><span className="xs muted">{a.label || a.category || a.entity_type} · {day(a.uploaded_at)} · {a.uploaded_by_name ?? ''}</span></a></li>)} />;
    case 'proposals': return <>
      <div className="alert info small"><Icon name="shield" size="sm" /><span>{tl(L2('You can follow up and record customer feedback. Prices, discounts and approvals are decided by Admin.', 'আপনি follow-up করতে ও গ্রাহকের মতামত লিখতে পারেন। দাম, discount ও অনুমোদন Admin ঠিক করেন।'))}{d.can.quotation_manage && ' ' + tl(L2('Your role can prepare quotations in the Admin Panel.', 'আপনার role Admin Panel-এ quotation তৈরি করতে পারে।'))}</span></div>
      <h3>{tl(L2('Requirement documents (CRD)', 'চাহিদার document (CRD)'))}</h3>
      <Rows items={d.crds} empty={tl(L2('No requirement document yet', 'এখনো চাহিদার document নেই'))} render={(x) => <li key={x.id} className="item"><a href={`/api/crds/${x.id}/pdf`} target="_blank" rel="noreferrer"><b>CRD v{x.version}</b><span className="xs muted">{day(x.created_at)}{x.approved_at ? ` · ${tl(L2('approved', 'অনুমোদিত'))} ${day(x.approved_at)}` : ''}</span></a><Badge value={x.status} options={CRD_STATUS} tone={tone(x.status)} /></li>} />
      <h3>{tl(L2('Quotations', 'Quotation'))}</h3>
      {d.quotations === null ? <p className="muted small"><Icon name="lock" size="sm" /> {tl(L2('Your role cannot view quotation amounts.', 'আপনার role quotation-এর টাকা দেখতে পারে না।'))}</p> :
        <Rows items={d.quotations} empty={tl(L2('No quotation yet', 'এখনো quotation নেই'))} render={(q) => <li key={q.id} className="item"><a href={`/api/quotations/${q.id}/pdf`} target="_blank" rel="noreferrer"><b>{q.number} v{q.version}{q.superseded ? ` (${tl(L2('replaced', 'বদলানো'))})` : ''}</b><span className="xs muted">₹{Number(q.total ?? 0).toLocaleString('en-IN')}{q.sent_at ? ` · ${tl(L2('sent', 'পাঠানো'))} ${day(q.sent_at)}` : ''}{q.valid_until ? ` · ${tl(L2('valid until', 'মেয়াদ'))} ${day(q.valid_until)}` : ''}</span></a><Badge value={q.status} options={QUOTE_STATUS} tone={tone(q.status)} /></li>} />}
    </>;
    case 'agreements': return d.agreements === null ? <p className="muted small"><Icon name="lock" size="sm" /> {tl(L2('Your role cannot view agreements.', 'আপনার role agreement দেখতে পারে না।'))}</p> :
      <Rows items={d.agreements} empty={tl(L2('No agreement yet. It comes after the quotation is accepted.', 'এখনো agreement নেই। Quotation গৃহীত হওয়ার পরে আসে।'))} render={(a) => <li key={a.id} className="item"><span className="vstack"><b>{a.signatory}</b><span className="xs muted">{tl(L2('Signed on', 'স্বাক্ষরের তারিখ'))} {day(a.signed_on)}</span>{a.note && <span className="xs tone-warn">{a.note}</span>}</span><Badge value={a.status} options={AGREEMENT_STATUS} tone={tone(a.status)} /></li>} />;
    case 'payments': return d.billing.detail ? <>
      <Rows items={d.billing.invoices} empty={tl(L2('No invoices issued', 'কোনো invoice ইস্যু হয়নি'))} render={(i) => <li key={i.id} className="item"><span className="vstack"><b>{i.number}</b><span className="xs muted">₹{Number(i.total).toLocaleString('en-IN')} · {tl(L2('paid', 'পরিশোধ'))} ₹{Number(i.paid).toLocaleString('en-IN')} · {tl(L2('due', 'শেষ তারিখ'))} {day(i.due_date)}</span></span><span className={`badge ${i.outstanding > 0 ? 'warn' : 'good'}`}>{i.payment_status}</span></li>} />
    </> : <div className="card flat">
      <div className="kv"><span>{tl(L2('Invoices issued', 'ইস্যু হওয়া invoice'))}</span><b>{d.billing.issued}</b></div>
      <div className="kv"><span>{tl(L2('Payment pending', 'Payment বাকি'))}</span><b>{d.billing.outstanding ? tl(L2('Yes', 'হ্যাঁ')) : tl(L2('No', 'না'))}</b></div>
      <div className="kv"><span>{tl(L2('Payment verified by Finance', 'Finance payment যাচাই করেছে'))}</span><b>{d.billing.paid ? tl(L2('Yes', 'হ্যাঁ')) : tl(L2('Not yet', 'এখনো নয়'))}</b></div>
      <p className="xs muted" style={{ marginTop: 8 }}><Icon name="lock" size="sm" /> {tl(L2('Amounts are visible to Finance. Only Finance can verify payments; you will be notified.', 'টাকার অঙ্ক Finance দেখে। শুধু Finance payment যাচাই করে; আপনি notification পাবেন।'))}</p>
    </div>;
    case 'project': return d.project ? <div className="card flat">
      <div className="kv"><span>{tl(L2('Project', 'Project'))}</span><b>{d.project.code}</b></div>
      <div className="kv"><span>{tl(L2('Stage', 'ধাপ'))}</span><Badge value={d.project.stage} options={PROJECT_STAGES} tone={tone(d.project.stage)} /></div>
      <div className="kv"><span>{tl(L2('Target date', 'লক্ষ্য তারিখ'))}</span><b>{day(d.project.target_date)}</b></div>
      {d.project.delivered_at && <div className="kv"><span>{tl(L2('Delivered', 'Delivery হয়েছে'))}</span><b>{day(d.project.delivered_at)}</b></div>}
      <h3>{tl(L2('Milestones', 'Milestone'))} ({d.project.milestones.filter((m: any) => m.done).length}/{d.project.milestones.length})</h3>
      {d.project.milestones.length ? <ul className="list">{d.project.milestones.map((m: any) => <li key={m.id} className="item"><span>{m.done ? '✓ ' : ''}{m.title}</span><span className="xs muted">{day(m.due)}</span></li>)}</ul> : <p className="muted small">{tl(L2('No milestones yet.', 'এখনো milestone নেই।'))}</p>}
    </div> : <Empty icon="code" title={tl(L2('No project yet', 'এখনো project নেই'))} text={tl(L2('A project starts after the agreement is approved and the sales handover is done.', 'Agreement অনুমোদন ও sales handover-এর পরে project শুরু হয়।'))} />;
    case 'followups': return <>
      <Rows items={d.followups} empty={tl(L2('No follow-ups yet', 'এখনো follow-up নেই'))} render={(f) => (
        <li key={f.id} className="item">
          <span className="vstack"><b>{f.done_at ? '✓ ' : ''}{day(f.due_date)}</b><span className="xs muted">{f.note ?? ''}{f.outcome ? ` → ${f.outcome}` : ''} · {f.assigned_name}</span></span>
          {!f.done_at && (d.mine ? <button type="button" className={f.due_date <= today ? 'primary' : ''} onClick={() => setFu(f)}>{due(f.due_date, today)}</button> : <span className="badge">{due(f.due_date, today)}</span>)}
        </li>)} />
      {fu && <FollowupSheet id={fu.id} phone={c.phone} note={fu.note} onClose={() => setFu(null)} onDone={() => { setFu(null); reload(); }} />}
    </>;
    case 'comms': return <>
      <div className="card flat">
        <div className="kv"><span>Email</span><span className={`badge ${d.comms.email ? 'good' : ''}`}>{d.comms.email ? tl(L2('Configured', 'চালু')) : tl(L2('Not configured', 'চালু নেই'))}</span></div>
        <div className="kv"><span>WhatsApp</span><span className={`badge ${d.comms.whatsapp ? 'good' : ''}`}>{d.comms.whatsapp ? tl(L2('Configured', 'চালু')) : tl(L2('Not configured', 'চালু নেই'))}</span></div>
        {d.comms.test_mode && <p className="xs tone-warn"><Icon name="alert" size="sm" /> {tl(L2('Test mode: messages reach only test recipients.', 'Test mode: শুধু test প্রাপকরা message পান।'))}</p>}
        <p className="xs muted">{tl(L2('Customer messages are sent by the system when Admin shares a quotation, document or invoice, using approved templates and the customer’s consent. To send something else, use “Ask Admin for help”. Nothing is shown as sent unless the provider accepted it.', 'Admin quotation, document বা invoice পাঠালে system অনুমোদিত template ও গ্রাহকের সম্মতি মেনে message পাঠায়। অন্য কিছু পাঠাতে “Admin-এর সাহায্য চান” ব্যবহার করুন। Provider গ্রহণ না করলে কিছুই “পাঠানো” দেখায় না।'))}</p>
      </div>
      <Rows items={d.comms.messages} empty={tl(L2('No messages recorded for this customer', 'এই গ্রাহকের কোনো message নেই'))} render={(m) => (
        <li key={m.id} className="item"><span className="vstack"><b><Icon name={m.channel === 'email' ? 'mail' : m.channel === 'whatsapp' ? 'chat' : 'globe'} size="sm" /> {m.subject ?? m.event}</b><span className="xs muted">{m.channel} · {when(m.sent_at ?? m.created_at)}{m.test ? ' · test' : ''}</span></span><span className={`badge ${tone(m.status)}`}>{m.status.replace('_', ' ')}</span></li>)} />
    </>;
    case 'support': return <Rows items={d.tickets} empty={tl(L2('No support tickets', 'কোনো support ticket নেই'))} render={(x) => <li key={x.id} className="item"><span className="vstack"><b>#{x.id} {x.title}</b><span className="xs muted">{day(x.created_at)} · {x.priority}</span></span><Badge value={x.status} options={TICKET_STATUS} tone={tone(x.status)} /></li>} />;
    case 'timeline': return d.timeline.length ? <div className="card flat"><ul className="timeline">{d.timeline.map((e: any, i: number) => <li key={i}><div className="when">{when(e.at)}{e.actor ? ` · ${e.actor}` : ''}</div><div className="t">{e.title}</div></li>)}</ul></div> : <Empty icon="clock" title={tl(L2('No history yet', 'এখনো কোনো ইতিহাস নেই'))} />;
    default: return <>
      <div className="card flat">
        <div className="kv"><span>{tl(L2('Assigned salesperson', 'দায়িত্বপ্রাপ্ত salesperson'))}</span><b>{c.assigned_name ?? '—'}</b></div>
        <div className="kv"><span>{tl(L2('Lead source', 'Lead-এর উৎস'))}</span><b>{c.lead_source ? tl(labelOf(LEAD_SOURCE, c.lead_source)) : '—'}</b></div>
        {c.interested_service && <div className="kv"><span>{tl(L2('Interested in', 'কীসে আগ্রহী'))}</span><b>{tl(labelOf(INTERESTED_SERVICES, c.interested_service))}</b></div>}
        <div className="kv"><span>{tl(L2('Lead created', 'Lead তৈরি'))}</span><b>{day(c.created_at)}{c.created_by_name ? ` · ${c.created_by_name}` : ''}</b></div>
        <div className="kv"><span>{tl(L2('Address', 'ঠিকানা'))}</span><b>{c.address ?? '—'}{c.maps_url && <> · <a href={c.maps_url} target="_blank" rel="noreferrer">Map</a></>}</b></div>
        {c.notes && <div className="kv"><span>{tl(L2('Notes', 'নোট'))}</span><span className="pre">{c.notes}</span></div>}
      </div>
      <h3>{tl(L2('Upcoming', 'আসন্ন'))}</h3>
      {d.followups.filter((f: any) => !f.done_at).length ? <div className="card flat"><ul className="list">{d.followups.filter((f: any) => !f.done_at).map((f: any) => <li key={f.id} className="item"><span>{f.note ?? tl(L2('Follow-up', 'Follow-up'))}</span><span className={`badge ${f.due_date < today ? 'bad' : f.due_date === today ? 'warn' : ''}`}>{due(f.due_date, today)}</span></li>)}</ul></div>
        : <p className="muted small">{tl(L2('No follow-up scheduled. Always agree the next date with the customer.', 'কোনো follow-up ঠিক নেই। গ্রাহকের সঙ্গে সবসময় পরের তারিখ ঠিক করুন।'))}</p>}
      {d.workflow.open_approvals.length > 0 && <div className="alert warn"><Icon name="hourglass" /><span>{tl(L2('Waiting for approval: ', 'অনুমোদনের অপেক্ষায়: '))}{d.workflow.open_approvals.join(', ')}</span></div>}
      <h3>{tl(L2('Recent history', 'সাম্প্রতিক ইতিহাস'))}</h3>
      {d.timeline.length ? <div className="card flat"><ul className="timeline">{d.timeline.slice(0, 5).map((e: any, i: number) => <li key={i}><div className="when">{when(e.at)}{e.actor ? ` · ${e.actor}` : ''}</div><div className="t">{e.title}</div></li>)}</ul></div> : <p className="muted small">—</p>}
      {d.assignments.length > 1 && <><h3>{tl(L2('Ownership history', 'দায়িত্বের ইতিহাস'))}</h3><div className="card flat"><ul className="list">{d.assignments.map((a: any) => <li key={a.id} className="item small"><span>{a.from_name ?? '—'} → <b>{a.to_name}</b>{a.reason ? ` (${a.reason})` : ''}</span><span className="xs muted">{day(a.created_at)}</span></li>)}</ul></div></>}
    </>;
  }
}
