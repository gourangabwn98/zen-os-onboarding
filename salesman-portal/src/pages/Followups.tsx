/**
 * Smart Follow-up Assistant (GET /sp/followups): due today, overdue, upcoming, waiting for the customer,
 * waiting for Admin / team, and completed. Every card shows the last interaction, the reason, the recommended
 * action and simple actions: call, record conversation, reschedule, mark done, ask Admin.
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FollowupSheet, HelpSheet, LogSheet, TaskCard } from '../actions';
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Empty, Loading, useDue, when, day } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;
const GROUPS = [['today', L2('Due today', 'আজ')], ['overdue', L2('Overdue', 'দেরি হয়েছে')], ['upcoming', L2('Upcoming', 'আসন্ন')], ['customer', L2('Waiting for customer', 'গ্রাহকের অপেক্ষায়')], ['admin', L2('Waiting for Admin', 'Admin-এর অপেক্ষায়')], ['done', L2('Completed', 'শেষ')]] as const;

export function Followups() {
  const { tl } = useT();
  const due = useDue();
  const [params, setParams] = useSearchParams();
  const [limit, setLimit] = useState(30);
  // Up to `limit` items per group; the server sends complete counts for the tabs.
  const { data: d, error, reload } = useLoad(`/sp/followups?limit=${limit}`, { cache: true, keepPrevious: true });
  useEffect(() => setLimit(30), [params]);
  const [sheet, setSheet] = useState<null | { kind: 'fu' | 'log' | 'help'; f: any }>(null);
  if (!d) return <><h1>{tl(L2('Follow-ups', 'Follow-up'))}</h1><Loading error={error} onRetry={reload} /></>;
  const lists: Record<string, any[]> = { today: d.today_list, overdue: d.overdue, upcoming: d.upcoming, customer: d.waiting_customer, admin: d.waiting_admin, done: d.completed };
  const KEY: Record<string, string> = { today: 'today_list', overdue: 'overdue', upcoming: 'upcoming', customer: 'waiting_customer', admin: 'waiting_admin', done: 'completed' };
  const total = (k: string) => d.counts?.[KEY[k]] ?? lists[k].length;
  const initial = params.get('g') ?? (total('overdue') ? 'overdue' : 'today');
  const g = lists[initial] ? initial : 'today';
  const rows = lists[g];
  const close = () => setSheet(null);
  const done = () => { setSheet(null); reload(); };
  return (
    <>
      <h1>{tl(L2('Follow-ups', 'Follow-up'))}</h1>
      <p className="muted small">{tl(L2('Keep every promise you make to a customer. Finish each follow-up with what happened and the next date.', 'গ্রাহককে দেওয়া প্রতিটি কথা রাখুন। প্রতিটি follow-up শেষ করুন কী হল আর পরের তারিখ লিখে।'))}</p>
      <div className="chips" role="tablist">
        {GROUPS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={g === k} onClick={() => setParams({ g: k }, { replace: true })}>{tl(l)} <span className="n" style={k === 'overdue' && total('overdue') ? { background: 'var(--bad)', color: '#fff' } : undefined}>{total(k)}</span></button>)}
      </div>
      {!rows.length ? <Empty icon={g === 'overdue' ? 'check' : 'calendar'} title={g === 'overdue' ? tl(L2('Nothing overdue — great work!', 'কিছুই দেরি হয়নি — খুব ভালো!')) : tl(L2('Nothing here', 'এখানে কিছু নেই'))} /> :
      g === 'customer' || g === 'admin' ? <ul className="list">{rows.map((t: any) => <TaskCard key={t.customer.id} item={t} today={d.today} onDone={reload} />)}</ul> :
      g === 'done' ? <div className="card flat"><ul className="list">{rows.map((f: any) => <li key={f.id} className="item"><Link to={`/customers/${f.customer_id}`}><b>{f.name}</b><span className="small muted">{f.outcome}</span></Link><span className="xs muted">{day(f.done_at)}</span></li>)}</ul></div> :
      <ul className="list">{rows.map((f: any) => (
        <li key={f.id} className="tcard" data-testid="followup-card">
          <span className={`ic ${f.due_date < d.today ? 'urgent' : f.due_date === d.today ? 'high' : ''}`}><Icon name="clock" /></span>
          <div className="body">
            <Link to={`/customers/${f.customer_id}`} className="title">{f.name}</Link>
            <div className="tags"><span className={`badge ${f.due_date < d.today ? 'bad' : f.due_date === d.today ? 'warn' : ''}`}><Icon name="calendar" size="sm" />{due(f.due_date, d.today)}</span>{f.city && <span className="badge">{f.city}</span>}</div>
            <span className="sub"><b>{tl(L2('Reason: ', 'কারণ: '))}</b>{f.note || tl(L2('General follow-up', 'সাধারণ follow-up'))}</span>
            {f.last && <span className="sub"><b>{tl(L2('Last interaction: ', 'শেষ যোগাযোগ: '))}</b>{f.last.summary} <span className="xs faint">({when(f.last.created_at)})</span></span>}
            {f.action && <span className="sub"><b>{tl(L2('Recommended: ', 'প্রস্তাবিত: '))}</b>{tl(f.action.title)}</span>}
            <div className="actions">
              {f.phone && <a className="button" href={`tel:${f.phone}`}><Icon name="phone" size="sm" />{tl(L2('Call', 'Call'))}</a>}
              <button type="button" onClick={() => setSheet({ kind: 'log', f })}><Icon name="chat" size="sm" />{tl(L2('Record', 'লিখুন'))}</button>
              <button type="button" className="primary" onClick={() => setSheet({ kind: 'fu', f })}><Icon name="check" size="sm" />{tl(L2('Done / reschedule', 'শেষ / তারিখ বদল'))}</button>
              <button type="button" className="ghost" onClick={() => setSheet({ kind: 'help', f })}><Icon name="life" size="sm" />{tl(L2('Ask Admin', 'Admin-কে জিজ্ঞাসা'))}</button>
            </div>
          </div>
        </li>))}</ul>}
      {rows.length < total(g) && <button type="button" className="block" onClick={() => setLimit(limit + 30)}>{tl(L2(`Load more (${total(g) - rows.length} more)`, `আরও দেখুন (আরও ${total(g) - rows.length}টি)`))}</button>}
      {sheet?.kind === 'fu' && <FollowupSheet id={sheet.f.id} phone={sheet.f.phone} note={sheet.f.note} onClose={close} onDone={done} />}
      {sheet?.kind === 'log' && <LogSheet customerId={sheet.f.customer_id} phone={sheet.f.phone} onClose={close} onDone={done} />}
      {sheet?.kind === 'help' && <HelpSheet customerId={sheet.f.customer_id} onClose={close} onDone={() => {}} />}
    </>
  );
}
