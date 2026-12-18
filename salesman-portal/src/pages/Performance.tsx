/** Personal performance from real records (GET /sp/performance). No targets or rankings are invented here. */
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Loading, SectionTitle } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;
const METRICS = [
  ['leads_created', 'plus', L2('Leads created', 'তৈরি করা Lead')], ['customers_contacted', 'phone', L2('Conversations recorded', 'লেখা কথোপকথন')],
  ['visits_completed', 'map', L2('Visits completed', 'সম্পূর্ণ visit')], ['requirements_submitted', 'list', L2('Requirements submitted', 'জমা দেওয়া চাহিদা')],
  ['proposals_shared', 'send', L2('Quotations shared', 'পাঠানো quotation')], ['customers_converted', 'star', L2('Customers converted', 'গ্রাহক হয়েছেন')],
  ['payments_verified', 'wallet', L2('Payments verified', 'যাচাই হওয়া payment')], ['followups_completed', 'check', L2('Follow-ups completed', 'শেষ করা follow-up')],
] as const;

export function Performance() {
  const { tl } = useT();
  const { data: d, error, reload } = useLoad('/sp/performance', { cache: true });
  if (!d) return <><h1>{tl(L2('My performance', 'আমার কাজের হিসাব'))}</h1><Loading error={error} onRetry={reload} /></>;
  const label = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return (
    <>
      <h1>{tl(L2('My performance', 'আমার কাজের হিসাব'))}</h1>
      <p className="muted small">{tl(L2('Counted from saved records only. Quality matters more than numbers — a complete visit is worth more than many half-done ones.', 'শুধু save হওয়া record থেকে গোনা। সংখ্যার চেয়ে মান বেশি জরুরি — একটি সম্পূর্ণ visit অনেক অসম্পূর্ণ visit-এর চেয়ে দামি।'))}</p>
      {d.overdue_now > 0 && <div className="alert bad"><Icon name="alert" /><span>{tl(L2(`${d.overdue_now} follow-up(s) are overdue right now.`, `এই মুহূর্তে ${d.overdue_now}টি follow-up-এর সময় পেরিয়ে গেছে।`))}</span></div>}
      <SectionTitle icon="chart" title={tl(L2('This week vs last week', 'এই সপ্তাহ বনাম গত সপ্তাহ'))} />
      <div className="card flat">{METRICS.map(([k, ic, l]) => { const m = d.metrics[k]; const diff = m.week - m.last_week; return (
        <div key={k} className="metric"><span className="hstack"><Icon name={ic} size="sm" />{tl(l)}</span>
          <span className="hstack"><b>{m.week}</b><span className={`trend ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`}>{diff > 0 ? `▲ ${diff}` : diff < 0 ? `▼ ${-diff}` : '—'}</span><span className="xs faint">{tl(L2('month', 'মাস'))}: {m.month}</span></span></div>); })}</div>
      {(['visits_completed', 'customers_contacted', 'followups_completed', 'leads_created'] as const).map((k) => { const m = d.metrics[k]; const max = Math.max(1, ...m.series); return (
        <div key={k} className="card">
          <div className="row"><b>{tl(METRICS.find((x) => x[0] === k)![2])}</b><span className="xs muted">{tl(L2('last 8 weeks', 'গত ৮ সপ্তাহ'))}</span></div>
          <div className="bars" role="img" aria-label={m.series.join(', ')}>{m.series.map((v: number, i: number) => <i key={i} className={v ? '' : 'zero'} style={{ height: `${Math.max(4, (v / max) * 100)}%` }} title={`${label(d.weeks[i])}: ${v}`} />)}</div>
          <div className="bars-x">{d.weeks.map((w: string) => <span key={w}>{label(w)}</span>)}</div>
        </div>); })}
    </>
  );
}
