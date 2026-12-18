import { Link, useNavigate } from 'react-router-dom';
import { api, useLoad } from '../api';
import { useT } from '../i18n';
import { Card, Empty, Loading, Progress, Ring, Stat, day, inr, useAccount, when } from '../ui';

export function Home({ notifications }: { notifications: { data?: any; reload(): void } }) {
  const { t, tl, lang } = useT();
  const me = useAccount();
  const nav = useNavigate();
  const { data: d, error, reload } = useLoad('/c/dashboard', { cache: true });
  if (!d) return <Loading error={error} onRetry={reload} />;
  const now = d.stages[d.current - 1];
  const next = d.stages.slice(d.current, d.current + 2);
  const mine = d.pending.filter((p: any) => p.who === 'customer');
  const team = d.pending.filter((p: any) => p.who === 'team');
  const pay = d.payment.status;
  return (
    <div className="fade">
      <section className="hero">
        <div className="hero-row">
          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
            <p className="muted">{t('home.hello')}, {me.name.split(' ')[0]} 👋</p>
            <h1>{d.business}</h1>
            {d.project && <p className="muted">{d.project.name} · {d.project.code}</p>}
            {now && <p style={{ marginTop: 12 }}><span className="badge" style={{ background: 'rgba(255,255,255,.18)', color: '#fff' }}>{t('home.now')}</span> <b>{tl(now.title)}</b></p>}
            {now && <p className="muted small">{tl(now.text)}</p>}
          </div>
          <div style={{ textAlign: 'center' }}><Ring percent={d.overall} /><div className="muted small">{t('home.progress')}</div></div>
        </div>
      </section>

      <div className="stats">
        <Stat icon="📋" value={mine.length} label="home.you" onClick={() => document.getElementById('todo')?.scrollIntoView({ behavior: 'smooth' })} />
        <Stat icon={pay === 'paid' ? '✅' : pay === 'overdue' ? '⏰' : '💳'} value={pay === 'none' ? '—' : pay === 'paid' ? t('pay.paid') : inr(d.payment.outstanding)} label="home.payment" onClick={() => nav('/billing')} />
        <Stat icon="💬" value={d.tickets.open} label="home.tickets" onClick={() => nav('/support')} />
        <Stat icon="📁" value={d.documents} label="home.docs" onClick={() => nav('/documents')} />
      </div>

      <div className="grid2">
        <Card title={<span id="todo">✨ {t('home.you')}</span>}>
          {mine.length ? mine.map((p: any) => <Link key={p.key} to={p.path} className="action you"><span className="chip" aria-hidden>👉</span><span className="grow"><b>{tl(p.title)}</b></span>›</Link>) : <Empty icon="🎉" text={t('home.allclear')} />}
          {team.map((p: any) => <div key={p.key} className="action"><span className="chip" aria-hidden>⚙️</span><span className="grow"><b>{tl(p.title)}</b><div className="muted small">{t('home.team')}</div></span></div>)}
        </Card>
        <Card title={`🧭 ${t('home.next')}`} actions={<Link to="/project" className="small">{t('nav.project')} ›</Link>}>
          {next.length ? <ul className="timeline">{next.map((s: any, i: number) => <li key={i}><span className="node">{d.current + i + 1}</span><b>{tl(s.title)}</b><div className="muted small">{tl(s.text)}</div></li>)}</ul> : <Empty icon="🏁" text="—" />}
          {d.project && <><div className="savebar" style={{ marginTop: 8 }}><span>{t('proj.tasks')}</span><b>{d.project.task_progress}%</b></div><Progress percent={d.project.task_progress} /></>}
        </Card>
      </div>

      {d.milestones.length > 0 && <Card title={`🏁 ${t('home.milestones')}`}>
        <ul className="list">{d.milestones.map((m: any) => <li key={m.id} className="item"><span className="grow"><b>{m.title}</b><span className="muted small">{m.due ? day(m.due) : ''}</span></span><span className={`badge ${m.done ? 'good' : 'warn'}`}>{m.done ? '✓' : '…'}</span></li>)}</ul>
      </Card>}

      {d.project?.links?.length > 0 && <Card title={`🔗 ${t('home.links')}`}>{d.project.links.map((l: any) => <a key={l.url} className="action" href={l.url} target="_blank" rel="noreferrer"><span className="chip" aria-hidden>🌐</span><span className="grow"><b>{l.label}</b><span className="muted small">{l.url}</span></span>↗</a>)}</Card>}

      <Card title={`🔔 ${t('home.news')}`} actions={notifications.data?.unread ? <button type="button" className="ghost" onClick={() => api('/c/notifications/read', {}).then(notifications.reload)}>{t('common.markRead')}</button> : undefined}>
        {!notifications.data?.rows?.length ? <Empty icon="📭" text="—" /> : <ul className="list">{notifications.data.rows.slice(0, 8).map((n: any) => <li key={n.id} className="item"><Link to={n.link || '/'}><b style={n.read_at ? { fontWeight: 500 } : undefined}>{lang === 'bn' ? n.title_bn : n.title_en}</b><span className="muted small">{when(n.created_at)}</span></Link></li>)}</ul>}
      </Card>
    </div>
  );
}
