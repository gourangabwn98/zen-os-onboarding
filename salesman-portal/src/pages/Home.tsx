/**
 * Home answers five questions at a glance: what should I do now, which customer needs attention, what is pending,
 * which follow-ups are due, and how am I doing. Everything comes from GET /sp/home (live records only).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { OWNER_LABEL, PRIORITY_LABEL, STAGE_TITLES } from '../../../shared/lifecycle';
import { ActionButton, FollowupSheet, TaskCard, iconFor } from '../actions';
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Empty, Loading, Progress, SectionTitle, initials, useDue, useMe, when } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;

export function Home() {
  const { tl, lang } = useT();
  const me = useMe();
  const due = useDue();
  const { data: d, error, reload } = useLoad('/sp/home', { cache: true });
  const [fu, setFu] = useState<any>(null);
  if (!d) return <Loading error={error} onRetry={reload} />;
  const hour = new Date().getHours();
  const greet = hour < 12 ? L2('Good morning', 'সুপ্রভাত') : hour < 17 ? L2('Good afternoon', 'শুভ অপরাহ্ন') : L2('Good evening', 'শুভ সন্ধ্যা');
  const dateText = new Date(d.today + 'T00:00:00').toLocaleDateString(lang === 'bn' ? 'bn-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const n = d.next;
  const followups = [...d.followups.filter((f: any) => f.due_date <= d.today)];
  return (
    <>
      <div className="greet">
        <div className="grow"><h1>{tl(greet)}, {me.name.split(' ')[0]}</h1><div className="date">{dateText}</div></div>
        <Link to="/profile" className="avatar" aria-label={tl(L2('Profile', 'Profile'))}>{initials(me.name)}</Link>
      </div>

      {n ? (
        <section className={`hero`} aria-labelledby="nba">
          <span className="eyebrow"><Icon name="spark" size="sm" />{tl(L2('Your next best action', 'আপনার পরের সেরা কাজ'))}</span>
          <h2 id="nba">{tl(n.action.title)}</h2>
          <div className="meta">
            <span className="chip"><Icon name="building" size="sm" />{n.customer.name}</span>
            <span className="chip"><Icon name="flag" size="sm" />{tl(STAGE_TITLES[n.journey.current as keyof typeof STAGE_TITLES])}</span>
            {n.action.priority !== 'normal' && n.action.owner === 'me' && <span className={`chip ${n.action.priority}`}>{tl(PRIORITY_LABEL[n.action.priority as 'urgent'])}</span>}
            {n.action.due && <span className="chip"><Icon name="calendar" size="sm" />{due(n.action.due, d.today)}</span>}
            {n.action.owner !== 'me' && <span className="chip"><Icon name="hourglass" size="sm" />{tl(OWNER_LABEL[n.action.owner as 'admin'])}</span>}
          </div>
          <div className="why"><b>{tl(L2('Why it matters: ', 'কেন দরকার: '))}</b>{tl(n.action.why)}</div>
          {n.action.blocked && <div className="why"><Icon name="lock" size="sm" /> {tl(n.action.blocked)}</div>}
          <ActionButton customerId={n.customer.id} action={n.action} onDone={reload} phone={n.customer.phone} />
        </section>
      ) : (
        <section className="hero done">
          <span className="eyebrow"><Icon name="check" size="sm" />{tl(L2('All caught up', 'সব কাজ শেষ'))}</span>
          <h2>{tl(L2('You have no customers yet. Start by adding your first lead.', 'এখনো কোনো গ্রাহক নেই। প্রথম Lead যোগ করে শুরু করুন।'))}</h2>
          <Link className="button primary" to="/customers/new"><Icon name="plus" size="sm" />{tl(L2('Add a lead', 'Lead যোগ করুন'))}</Link>
        </section>
      )}

      <div className="quick">
        <Link to="/customers/new" className="button"><span className="ic"><Icon name="plus" /></span>{tl(L2('Add lead', 'Lead যোগ করুন'))}</Link>
        <Link to="/new" className="button"><span className="ic"><Icon name="map" /></span>{tl(L2('Start visit', 'Visit শুরু'))}</Link>
        <Link to="/followups" className="button"><span className="ic"><Icon name="calendar" /></span>{tl(L2('Follow-ups', 'Follow-up'))}{d.counts.overdue + d.counts.due_today > 0 ? ` (${d.counts.overdue + d.counts.due_today})` : ''}</Link>
      </div>

      <div className="homegrid">
        <div>
          <SectionTitle icon="sun" title={tl(L2('Today', 'আজ'))} action={<Link to="/tasks">{tl(L2('All tasks', 'সব কাজ'))} ({d.counts.my_tasks})</Link>} />
          {!d.visits.length && !followups.length ? <Empty icon="sun" title={tl(L2('Nothing scheduled for today', 'আজকের জন্য কিছু ঠিক করা নেই'))} text={tl(L2('Use the time to call new leads or check customers waiting for you.', 'এই সময়ে নতুন Lead-কে call করুন বা আপনার অপেক্ষায় থাকা গ্রাহকদের দেখুন।'))} /> :
          <ul className="list">
            {d.visits.map((v: any) => (
              <li key={'v' + v.id} className="tcard">
                <span className={`ic ${v.review_status === 'correction_requested' ? 'urgent' : ''}`}><Icon name="map" /></span>
                <div className="body">
                  <span className="title">{v.name}</span>
                  <span className="sub">{v.review_status === 'correction_requested' ? tl(L2('Admin asked for corrections', 'Admin সংশোধন চেয়েছেন')) : tl(L2('Visit in progress', 'Visit চলছে'))}{v.city ? ` · ${v.city}` : ''}</span>
                  <div className="row"><Progress percent={v.percent} /><span className="small">{v.percent}%</span></div>
                  <div className="actions"><Link className="button primary" to={`/visits/${v.id}`}>{tl(L2('Continue visit', 'Visit চালিয়ে যান'))}<Icon name="arrow" size="sm" /></Link></div>
                </div>
              </li>
            ))}
            {followups.map((f: any) => (
              <li key={'f' + f.id} className="tcard">
                <span className={`ic ${f.due_date < d.today ? 'urgent' : 'high'}`}><Icon name="clock" /></span>
                <div className="body">
                  <Link to={`/customers/${f.customer_id}`} className="title">{f.restaurant_name}</Link>
                  <span className="sub">{f.note || tl(L2('Follow-up', 'Follow-up'))}</span>
                  <div className="tags"><span className={`badge ${f.due_date < d.today ? 'bad' : 'warn'}`}><Icon name="calendar" size="sm" />{due(f.due_date, d.today)}</span></div>
                  <div className="actions">
                    {f.phone && <a className="button" href={`tel:${f.phone}`}><Icon name="phone" size="sm" />{tl(L2('Call', 'Call'))}</a>}
                    <button type="button" className="primary" onClick={() => setFu(f)}>{tl(L2('Update', 'আপডেট'))}</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>}

          <SectionTitle icon="user" title={tl(L2('Waiting for your action', 'আপনার কাজের অপেক্ষায়'))} />
          {d.waiting_for_me.length ? <ul className="list">{d.waiting_for_me.map((t: any) => <TaskCard key={t.customer.id} item={t} today={d.today} onDone={reload} />)}</ul>
            : <Empty icon="check" title={tl(L2('Nothing else is waiting for you', 'আর কিছু আপনার অপেক্ষায় নেই'))} />}

          <SectionTitle icon="users" title={tl(L2('Leads in progress', 'চলমান Lead'))} action={<Link to="/customers?kind=lead">{tl(L2('See all', 'সব দেখুন'))}</Link>} />
          {d.leads.length ? <ul className="list">{d.leads.map((t: any) => (
            <li key={t.customer.id}><Link to={`/customers/${t.customer.id}`} className="tcard link">
              <span className="ic"><Icon name={iconFor(t.action)} /></span>
              <div className="body"><span className="title">{t.customer.name}</span><span className="sub">{tl(STAGE_TITLES[t.journey.current as 'lead'])} · {tl(t.action.title)}</span><div className="row"><Progress percent={t.journey.percent} /><span className="xs muted">{t.journey.percent}%</span></div></div>
              <Icon name="right" />
            </Link></li>))}</ul>
            : <Empty icon="plus" title={tl(L2('No open leads', 'কোনো চলমান Lead নেই'))} text={tl(L2('Add a lead whenever you meet a business that could use our services.', 'আমাদের service কাজে লাগতে পারে এমন ব্যবসা পেলেই Lead যোগ করুন।'))}><Link className="button primary" to="/customers/new">{tl(L2('Add lead', 'Lead যোগ করুন'))}</Link></Empty>}
        </div>

        <div>
          <SectionTitle icon="chart" title={tl(L2('This week', 'এই সপ্তাহ'))} action={<Link to="/performance">{tl(L2('Details', 'বিস্তারিত'))}</Link>} />
          <div className="card"><div className="strip">
            <div><b>{d.week.conversations}</b><span>{tl(L2('Conversations', 'কথোপকথন'))}</span></div>
            <div><b>{d.week.visits}</b><span>{tl(L2('Visits', 'Visit'))}</span></div>
            <div><b>{d.week.followups}</b><span>{tl(L2('Follow-ups', 'Follow-up'))}</span></div>
            <div><b>{d.week.leads}</b><span>{tl(L2('New leads', 'নতুন Lead'))}</span></div>
          </div>
          {d.counts.overdue > 0 && <p className="small tone-bad" style={{ marginTop: 10 }}><Icon name="alert" size="sm" /> {tl(L2(`${d.counts.overdue} follow-up(s) overdue`, `${d.counts.overdue}টি follow-up-এর সময় পেরিয়ে গেছে`))}</p>}
          </div>

          <SectionTitle icon="hourglass" title={tl(L2('Waiting for Admin / team', 'Admin / দলের অপেক্ষায়'))} />
          {d.awaiting_admin.length ? <div className="card flat"><ul className="list">{d.awaiting_admin.map((t: any) => (
            <li key={t.customer.id} className="item"><Link to={`/customers/${t.customer.id}`}><b>{t.customer.name}</b><span className="muted small">{tl(t.action.title)}</span></Link><span className="badge warn">{tl(OWNER_LABEL[t.action.owner as 'admin'])}</span></li>))}</ul></div>
            : <p className="muted small">{tl(L2('Nothing is waiting for Admin.', 'Admin-এর কাছে কিছু অপেক্ষায় নেই।'))}</p>}

          <SectionTitle icon="check" title={tl(L2('Recently completed', 'সম্প্রতি করা কাজ'))} />
          {d.recent.length ? <div className="card flat"><ul className="timeline">{d.recent.map((a: any) => <li key={a.id}><div className="when">{when(a.created_at)}</div><Link to={`/customers/${a.customer_id}`} className="t">{a.restaurant_name}</Link><div className="small muted">{a.summary}</div></li>)}</ul></div>
            : <p className="muted small">{tl(L2('Your completed work will appear here.', 'আপনার করা কাজ এখানে দেখাবে।'))}</p>}
        </div>
      </div>
      {fu && <FollowupSheet id={fu.id} phone={fu.phone} note={fu.note} onClose={() => setFu(null)} onDone={() => { setFu(null); reload(); }} />}
    </>
  );
}
