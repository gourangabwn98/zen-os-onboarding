/**
 * Turns a calculated next action into one obvious button, and provides the sheets that record work:
 * conversation log, follow-up complete / reschedule, and "Ask Admin for help". Every save goes to the server and
 * the screen shows success only after the server confirmed it.
 */
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { OWNER_LABEL, PRIORITY_LABEL, type NextAction } from '../../shared/lifecycle';
import { api } from './api';
import { Icon } from './icons';
import { useT } from './i18n';
import { ErrorBox, Sheet, adminHref, useAction, useDue } from './ui';

const L2 = (en: string, bn: string) => [en, bn] as const;

/** Starts (or reopens this salesperson's draft of) a visit and opens it. */
export function useStartVisit() {
  const nav = useNavigate();
  const action = useAction();
  return { ...action, start: (customerId: number) => action.run(async () => nav(`/visits/${(await api(`/customers/${customerId}/visits`, {})).id}`)) };
}

/** The main button for an action. `big` makes it full width. */
export function ActionButton({ customerId, action, onDone, big, primary = true, phone }: { customerId: number; action: NextAction; onDone?(): void; big?: boolean; primary?: boolean; phone?: string | null }) {
  const { tl } = useT();
  const [sheet, setSheet] = useState<null | 'log' | 'followup'>(null);
  const visit = useStartVisit();
  const t = action.target;
  const cls = `button ${primary ? 'primary' : ''} ${big ? 'big block' : ''}`;
  const label = <>{tl(action.cta)} <Icon name={t.kind === 'admin' ? 'external' : 'arrow'} size="sm" /></>;
  let el: ReactNode;
  if (t.kind === 'visit' && t.id) el = <Link className={cls} to={`/visits/${t.id}`}>{label}</Link>;
  else if (t.kind === 'visit') el = <button type="button" className={cls} disabled={visit.busy} onClick={() => visit.start(customerId)}>{label}</button>;
  else if (t.kind === 'tab') el = <Link className={cls} to={`/customers/${customerId}?tab=${t.tab}`}>{label}</Link>;
  else if (t.kind === 'admin') el = <a className={cls} href={adminHref(t.path)} target="_blank" rel="noreferrer">{label}</a>;
  else el = <button type="button" className={cls} onClick={() => setSheet(t.kind === 'followup' ? 'followup' : 'log')}>{label}</button>;
  return <>
    {el}
    <ErrorBox error={visit.error} />
    {sheet === 'log' && <LogSheet customerId={customerId} phone={phone} onClose={() => setSheet(null)} onDone={() => { setSheet(null); onDone?.(); }} />}
    {sheet === 'followup' && t.kind === 'followup' && <FollowupSheet id={t.id} phone={phone} onClose={() => setSheet(null)} onDone={() => { setSheet(null); onDone?.(); }} />}
  </>;
}

const OWNER_TONE: Record<string, string> = { me: 'brand', admin: 'warn', customer: 'info', team: '' };
const PRIORITY_TONE: Record<string, string> = { urgent: 'bad', high: 'warn', normal: '', low: '' };
const ICON_BY_KEY: Record<string, string> = {
  fix_visit: 'edit', followup_overdue: 'clock', followup_today: 'phone', continue_visit: 'map', first_contact: 'phone', start_visit: 'map', await_visit_review: 'hourglass',
  visit_rejected: 'alert', prepare_crd: 'file', await_crd: 'hourglass', await_crd_review: 'hourglass', crd_customer_review: 'user', crd_revision: 'edit', prepare_quotation: 'rupee',
  await_quotation: 'hourglass', finish_quotation: 'rupee', await_quote_approval: 'shield', share_quotation: 'send', quote_followup: 'phone', quote_revision: 'chat', prepare_agreement: 'file',
  await_agreement: 'shield', agreement_fix: 'alert', handover: 'box', payment_followup: 'wallet', project_progress: 'code', after_sales: 'star', relationship: 'chat', lost: 'flag',
};
export const iconFor = (a: NextAction) => ICON_BY_KEY[a.key] ?? 'spark';

/** A task card: what, for whom, why, due, who is responsible, and — when blocked — exactly why. */
export function TaskCard({ item, today, onDone, showCustomer = true }: { item: { customer: any; action: NextAction }; today: string; onDone?(): void; showCustomer?: boolean }) {
  const { tl } = useT();
  const due = useDue();
  const a = item.action;
  const wait = a.owner !== 'me';
  return (
    <li className="tcard">
      <span className={`ic ${wait ? 'wait' : a.priority === 'urgent' ? 'urgent' : a.priority === 'high' ? 'high' : ''}`}><Icon name={iconFor(a)} /></span>
      <div className="body">
        {showCustomer && <Link to={`/customers/${item.customer.id}`} className="xs faint" style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }}>{item.customer.name}{item.customer.city ? ` · ${item.customer.city}` : ''}</Link>}
        <span className="title">{tl(a.title)}</span>
        <span className="sub">{tl(a.why)}</span>
        <div className="tags">
          <span className={`badge ${OWNER_TONE[a.owner]}`}><Icon name={a.owner === 'me' ? 'user' : 'hourglass'} size="sm" />{tl(OWNER_LABEL[a.owner])}</span>
          {a.owner === 'me' && a.priority !== 'normal' && <span className={`badge ${PRIORITY_TONE[a.priority]}`}>{tl(PRIORITY_LABEL[a.priority])}</span>}
          {a.due && <span className={`badge ${a.due < today ? 'bad' : a.due === today ? 'warn' : ''}`}><Icon name="calendar" size="sm" />{due(a.due, today)}</span>}
        </div>
        {a.blocked && <div className="blocked"><Icon name="lock" size="sm" /><span>{tl(a.blocked)}</span></div>}
        <details className="xs muted"><summary style={{ cursor: 'pointer', minHeight: 32, display: 'flex', alignItems: 'center' }}>{tl(L2('How to complete this', 'কীভাবে শেষ করবেন'))}</summary><p className="small">{tl(a.how)}</p></details>
        <div className="actions" style={{ marginTop: 4 }}>
          {item.customer.phone && <a className="button" href={`tel:${item.customer.phone}`} aria-label={tl(L2('Call', 'Call'))}><Icon name="phone" size="sm" />{tl(L2('Call', 'Call'))}</a>}
          <ActionButton customerId={item.customer.id} action={a} onDone={onDone} primary={!wait} phone={item.customer.phone} />
        </div>
      </div>
    </li>
  );
}

/* ---------------- record a conversation ---------------- */
const CHANNELS = [['call', 'phone', L2('Phone call', 'Phone call')], ['meeting', 'users', L2('Meeting', 'সাক্ষাৎ')], ['message', 'chat', L2('Message', 'Message')], ['email', 'mail', L2('Email', 'Email')]] as const;
const OUTCOMES = [
  ['reached', L2('Spoke with them', 'কথা হয়েছে')], ['interested', L2('Interested', 'আগ্রহী')], ['call_back', L2('Call back later', 'পরে call করতে বলেছেন')],
  ['no_answer', L2('No answer', 'ফোন ধরেননি')], ['not_interested', L2('Not interested', 'আগ্রহী নন')], ['info', L2('Just a note', 'শুধু নোট')],
] as const;
export function LogSheet({ customerId, phone, onClose, onDone }: { customerId: number; phone?: string | null; onClose(): void; onDone(): void }) {
  const { tl } = useT();
  const [v, set] = useState({ channel: 'call', outcome: 'reached', text: '', next_date: '', next_note: '' });
  const { busy, error, run } = useAction();
  const needsReason = v.outcome === 'not_interested';
  const needsDate = v.outcome === 'call_back';
  const save = () => run(async () => { await api(`/sp/customers/${customerId}/log`, { ...v, next_date: v.next_date || undefined }); onDone(); });
  return (
    <Sheet title={tl(L2('Record a conversation', 'কথোপকথন লিখুন'))} onClose={onClose}>
      <p className="muted small">{tl(L2('Write what was said, so you and your team remember. This is saved in the customer’s timeline.', 'কী কথা হল লিখুন, যাতে আপনি ও আপনার দল মনে রাখতে পারেন। এটি গ্রাহকের timeline-এ থাকবে।'))}</p>
      {phone && <a className="button block" href={`tel:${phone}`}><Icon name="phone" size="sm" />{tl(L2('Call now', 'এখনই call করুন'))} · {phone}</a>}
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="fields">
        <div className="field"><label>{tl(L2('How did you talk?', 'কীভাবে কথা হল?'))}</label>
          <div className="choice">{CHANNELS.map(([k, ic, l]) => <button key={k} type="button" aria-pressed={v.channel === k} onClick={() => set({ ...v, channel: k })}><Icon name={ic} size="sm" />{tl(l)}</button>)}</div></div>
        <div className="field"><label>{tl(L2('What happened?', 'কী হল?'))}</label>
          <div className="choice">{OUTCOMES.map(([k, l]) => <button key={k} type="button" aria-pressed={v.outcome === k} onClick={() => set({ ...v, outcome: k })}>{tl(l)}</button>)}</div></div>
        <div className="field"><label htmlFor="log-text">{needsReason ? tl(L2('Why are they not interested?', 'কেন আগ্রহী নন?')) : tl(L2('Notes', 'নোট'))}{needsReason && <b className="req"> *</b>}</label>
          <textarea id="log-text" rows={3} value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} required={needsReason} placeholder={tl(L2('e.g. Owner wants a demo next week; worried about staff training', 'যেমন: মালিক পরের সপ্তাহে demo চান; staff training নিয়ে চিন্তিত'))} /></div>
        <div className="field"><label htmlFor="log-next">{tl(L2('Next follow-up date', 'পরের follow-up-এর তারিখ'))}{needsDate && <b className="req"> *</b>}</label>
          <span className="hint">{tl(L2('Always agree the next step before ending the conversation.', 'কথা শেষ করার আগে সবসময় পরের ধাপ ঠিক করুন।'))}</span>
          <input id="log-next" type="date" value={v.next_date} onChange={(e) => set({ ...v, next_date: e.target.value })} required={needsDate} /></div>
        {v.next_date && <div className="field"><label htmlFor="log-nn">{tl(L2('Reason for the follow-up', 'Follow-up-এর কারণ'))}</label><input id="log-nn" value={v.next_note} onChange={(e) => set({ ...v, next_note: e.target.value })} placeholder={tl(L2('e.g. Confirm visit time', 'যেমন: Visit-এর সময় নিশ্চিত করা'))} /></div>}
        {needsReason && <div className="alert warn small">{tl(L2('The lead will be marked “Lost”. You can reopen it later by recording a new conversation.', 'Lead “হাতছাড়া” হবে। পরে নতুন কথোপকথন লিখে আবার চালু করা যাবে।'))}</div>}
        <ErrorBox error={error} />
        <button type="submit" className="primary big" disabled={busy}>{busy ? tl(L2('Saving…', 'Save হচ্ছে…')) : tl(L2('Save conversation', 'কথোপকথন save করুন'))}</button>
      </form>
    </Sheet>
  );
}

/* ---------------- follow-up: complete or reschedule ---------------- */
export function FollowupSheet({ id, phone, onClose, onDone, note }: { id: number; phone?: string | null; note?: string | null; onClose(): void; onDone(): void }) {
  const { tl } = useT();
  const [mode, setMode] = useState<'done' | 'move'>('done');
  const [v, set] = useState({ outcome: '', next_date: '', next_note: '', due_date: '', reason: '' });
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    if (mode === 'done') await api(`/sp/followups/${id}/complete`, { outcome: v.outcome, next_date: v.next_date || undefined, next_note: v.next_note || undefined });
    else await api(`/sp/followups/${id}/reschedule`, { due_date: v.due_date, reason: v.reason || undefined });
    onDone();
  });
  return (
    <Sheet title={tl(L2('Follow-up', 'Follow-up'))} onClose={onClose}>
      {note && <p className="muted"><b>{tl(L2('Reason:', 'কারণ:'))}</b> {note}</p>}
      {phone && <a className="button block" href={`tel:${phone}`}><Icon name="phone" size="sm" />{tl(L2('Call now', 'এখনই call করুন'))} · {phone}</a>}
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'done'} onClick={() => setMode('done')}><Icon name="check" size="sm" />{tl(L2('Mark done', 'শেষ হয়েছে'))}</button>
        <button type="button" role="tab" aria-selected={mode === 'move'} onClick={() => setMode('move')}><Icon name="calendar" size="sm" />{tl(L2('Reschedule', 'তারিখ বদলান'))}</button>
      </div>
      <form className="fields" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {mode === 'done' ? <>
          <div className="field"><label htmlFor="fu-out">{tl(L2('What happened?', 'কী হল?'))}<b className="req"> *</b></label><textarea id="fu-out" rows={3} value={v.outcome} onChange={(e) => set({ ...v, outcome: e.target.value })} required placeholder={tl(L2('e.g. Customer will decide after talking to partner', 'যেমন: Partner-এর সঙ্গে কথা বলে সিদ্ধান্ত জানাবেন'))} /></div>
          <div className="field"><label htmlFor="fu-next">{tl(L2('Next follow-up date (recommended)', 'পরের follow-up-এর তারিখ (দেওয়া ভালো)'))}</label><input id="fu-next" type="date" value={v.next_date} onChange={(e) => set({ ...v, next_date: e.target.value })} /></div>
          {v.next_date && <div className="field"><label htmlFor="fu-nn">{tl(L2('Reason for the next follow-up', 'পরের follow-up-এর কারণ'))}</label><input id="fu-nn" value={v.next_note} onChange={(e) => set({ ...v, next_note: e.target.value })} /></div>}
        </> : <>
          <div className="field"><label htmlFor="fu-date">{tl(L2('New date', 'নতুন তারিখ'))}<b className="req"> *</b></label><input id="fu-date" type="date" value={v.due_date} onChange={(e) => set({ ...v, due_date: e.target.value })} required /></div>
          <div className="field"><label htmlFor="fu-why">{tl(L2('Why is it moving?', 'কেন তারিখ বদলাচ্ছে?'))}</label><input id="fu-why" value={v.reason} onChange={(e) => set({ ...v, reason: e.target.value })} placeholder={tl(L2('e.g. Customer travelling until Monday', 'যেমন: গ্রাহক সোমবার পর্যন্ত বাইরে'))} /></div>
        </>}
        <ErrorBox error={error} />
        <button type="submit" className="primary big" disabled={busy}>{busy ? tl(L2('Saving…', 'Save হচ্ছে…')) : tl(L2('Save', 'Save করুন'))}</button>
      </form>
    </Sheet>
  );
}

/* ---------------- ask Admin for help ---------------- */
const TOPICS = [['approval', L2('Need an approval', 'অনুমোদন দরকার')], ['revision', L2('Customer wants changes', 'গ্রাহক বদল চান')], ['pricing', L2('Price / discount question', 'দাম / discount প্রশ্ন')], ['technical', L2('Technical question', 'Technical প্রশ্ন')], ['other', L2('Something else', 'অন্য কিছু')]] as const;
export function HelpSheet({ customerId, onClose, onDone }: { customerId: number; onClose(): void; onDone(): void }) {
  const { tl } = useT();
  const [v, set] = useState({ topic: 'approval', message: '' });
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Sheet title={tl(L2('Ask Admin for help', 'Admin-এর সাহায্য চান'))} onClose={onClose}>
      {sent ? <div className="alert good"><Icon name="check" /><div className="grow"><b>{tl(L2('Request sent', 'অনুরোধ পাঠানো হয়েছে'))}</b><p>{tl(L2('Admin has been notified. The request is saved in the customer timeline.', 'Admin notification পেয়েছেন। অনুরোধ গ্রাহকের timeline-এ রাখা আছে।'))}</p></div></div> :
      <form className="fields" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/sp/customers/${customerId}/help`, v); setSent(true); onDone(); }); }}>
        <p className="muted small">{tl(L2('Prices, discounts, payments and status changes are decided by Admin. Tell them exactly what you need.', 'দাম, discount, payment ও status বদল Admin ঠিক করেন। ঠিক কী দরকার জানিয়ে দিন।'))}</p>
        <div className="choice">{TOPICS.map(([k, l]) => <button key={k} type="button" aria-pressed={v.topic === k} onClick={() => set({ ...v, topic: k })}>{tl(l)}</button>)}</div>
        <div className="field"><label htmlFor="help-msg">{tl(L2('Your message', 'আপনার বার্তা'))}<b className="req"> *</b></label><textarea id="help-msg" rows={4} value={v.message} onChange={(e) => set({ ...v, message: e.target.value })} required placeholder={tl(L2('e.g. Customer asks for 10% discount if they sign this week', 'যেমন: এই সপ্তাহে সই করলে গ্রাহক ১০% discount চান'))} /></div>
        <ErrorBox error={error} />
        <button type="submit" className="primary big" disabled={busy}>{busy ? tl(L2('Sending…', 'পাঠানো হচ্ছে…')) : tl(L2('Send to Admin', 'Admin-কে পাঠান'))}</button>
      </form>}
    </Sheet>
  );
}
