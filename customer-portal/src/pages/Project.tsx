import { useLoad } from '../api';
import { useT } from '../i18n';
import { Card, Empty, Loading, Progress, day } from '../ui';

export function Project() {
  const { t, tl } = useT();
  const { data: d, error, reload } = useLoad('/c/project', { cache: true });
  if (!d) return <Loading error={error} onRetry={reload} />;
  const who = (w: string) => (w === 'customer' ? ['badge warn', '👤'] : w === 'team' ? ['badge', '⚙️'] : ['badge violet', '🤝']);
  return <div className="fade">
    <h1>{t('proj.title')}</h1>
    <div className="grid2" style={{ marginTop: 14 }}>
      <Card title={`🧭 ${t('home.progress')}: ${d.overall}%`}>
        <Progress percent={d.overall} />
        {d.project ? <div style={{ marginTop: 14 }}>
          <p><b>{d.project.name}</b> <span className="muted">· {d.project.code}</span></p>
          <div className="savebar"><span>{t('proj.tasks')}</span><b>{d.project.task_progress}%</b></div><Progress percent={d.project.task_progress} />
          {d.project.target_date && <p className="muted small" style={{ marginTop: 8 }}>{t('proj.target')}: {day(d.project.target_date)}</p>}
          {d.project.links?.map((l: any) => <a key={l.url} className="action" href={l.url} target="_blank" rel="noreferrer"><span className="chip">🌐</span><span className="grow"><b>{l.label}</b><span className="muted small">{l.url}</span></span>↗</a>)}
        </div> : <Empty icon="🛠️" text={t('proj.none')} />}
        {d.milestones.length > 0 && <><h3>🏁 {t('home.milestones')}</h3><ul className="list">{d.milestones.map((m: any) => <li key={m.id} className="item"><span className="grow"><b>{m.title}</b><span className="muted small">{m.due ? day(m.due) : ''}</span></span><span className={`badge ${m.done ? 'good' : 'warn'}`}>{m.done ? '✓' : '…'}</span></li>)}</ul></>}
      </Card>
      <Card>
        <ul className="timeline">{d.stages.map((s: any, i: number) => {
          const [cls, ic] = who(s.who);
          return <li key={i} className={s.done ? 'done' : s.current ? 'now' : ''}><span className="node">{s.done ? '✓' : i + 1}</span>
            <b>{tl(s.title)}</b> <span className={cls} title={s.who}>{ic}</span><div className="muted small">{tl(s.text)}</div></li>;
        })}</ul>
      </Card>
    </div>
  </div>;
}
