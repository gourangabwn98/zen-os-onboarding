import { Link, useNavigate } from 'react-router-dom';
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Loading, Progress, Section, Stat, day, useMe } from '../ui';

export function FollowupItem({ f }: { f: any }) {
  return (
    <li className="item">
      <Link to={`/customers/${f.customer_id}`}><b>{f.restaurant_name}</b><span className="muted">{day(f.due_date)}{f.note ? ` · ${f.note}` : ''}</span></Link>
      {f.phone && <a className="button icon" href={`tel:${f.phone}`} aria-label={`Call ${f.restaurant_name}`}>📞</a>}
    </li>
  );
}
export function DraftItem({ v }: { v: any }) {
  const { t } = useT();
  return (
    <li className="item">
      <Link to={`/visits/${v.id}`}><b>{v.restaurant_name}</b><span className="muted">{v.city} · {v.progress.percent}%</span><Progress percent={v.progress.percent} /></Link>
      <Link className="button primary" to={`/visits/${v.id}`}>{t('cust.continueVisit')}</Link>
    </li>
  );
}

export function Home() {
  const { t } = useT();
  const me = useMe();
  const nav = useNavigate();
  const { data: d, error, reload } = useLoad('/sp/dashboard');
  if (!d) return <Loading error={error} onRetry={reload} />;
  const c = d.counts;
  return (
    <>
      <h1>{t('home.hello')}, {me.name.split(' ')[0]}</h1>
      <p className="muted">{t('nav.dashboard')} · {day(d.today)}</p>
      {d.corrections.length > 0 && <div className="alert bad"><b>{t('home.corrections')}</b><ul className="list">{d.corrections.map((v: any) => <DraftItem key={v.id} v={v} />)}</ul></div>}
      <div className="stats">
        <Stat value={c.assigned} label="c.assigned" onClick={() => nav('/customers')} />
        <Stat value={c.new_leads} label="c.new_leads" onClick={() => nav('/customers?kind=lead')} />
        <Stat value={c.active_customers} label="c.active_customers" onClick={() => nav('/customers?kind=customer')} />
        <Stat value={c.visits_completed} label="c.visits_completed" tone="good" onClick={() => nav('/tasks?tab=done')} />
        <Stat value={c.pending_visits} label="c.pending_visits" tone={c.pending_visits ? 'warn' : ''} onClick={() => nav('/tasks')} />
        <Stat value={c.followups_due} label="c.followups_due" tone={c.followups_due ? 'bad' : ''} onClick={() => nav('/tasks')} />
        <Stat value={c.completed_forms} label="c.completed_forms" tone="good" />
        <Stat value={c.pending_submissions} label="c.pending_submissions" tone={c.pending_submissions ? 'warn' : ''} onClick={() => nav('/tasks')} />
      </div>
      <Link to="/new" className="button primary big block">＋ {t('home.startVisit')}</Link>
      <Section title={t('nav.todayVisits')}>
        {!d.today_followups.length && !d.today_visits.length ? <p className="muted">{t('home.nothingToday')}</p> : <ul className="list">
          {d.today_visits.map((v: any) => <DraftItem key={'v' + v.id} v={v} />)}
          {d.today_followups.map((f: any) => <FollowupItem key={'f' + f.id} f={f} />)}
        </ul>}
      </Section>
      {d.overdue_followups.length > 0 && <Section title={<span className="tone-bad">{t('nav.overdue')}</span>}><ul className="list">{d.overdue_followups.map((f: any) => <FollowupItem key={f.id} f={f} />)}</ul></Section>}
      <Section title={t('nav.upcoming')}>{d.upcoming_followups.length ? <ul className="list">{d.upcoming_followups.map((f: any) => <FollowupItem key={f.id} f={f} />)}</ul> : <p className="muted">{t('v.none')}</p>}</Section>
      {d.drafts.length > 0 && <Section title={t('nav.drafts')}><ul className="list">{d.drafts.map((v: any) => <DraftItem key={v.id} v={v} />)}</ul></Section>}
    </>
  );
}
