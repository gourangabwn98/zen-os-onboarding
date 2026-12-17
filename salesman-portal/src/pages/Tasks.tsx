import { Link, useSearchParams } from 'react-router-dom';
import { REVIEW_STATUS } from '../../../shared/salesportal';
import { api, useLoad } from '../api';
import { useT } from '../i18n';
import { Badge, Loading, Section, day, when } from '../ui';
import { DraftItem, FollowupItem } from './Home';

const reviewTone = (s: string) => (s === 'approved' ? 'good' : s === 'pending' ? 'warn' : 'bad');

export function Tasks() {
  const { t, lang } = useT();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'done' ? 'done' : 'pending';
  const { data: d, error, reload } = useLoad('/sp/dashboard');
  const notes = useLoad('/notifications');
  if (!d) return <Loading error={error} onRetry={reload} />;
  const pendingCount = d.drafts.length + d.overdue_followups.length + d.today_followups.length;
  return (
    <>
      <h1>{t('nav.tasks')}</h1>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'pending'} onClick={() => setParams({})}>{t('nav.pending')} ({pendingCount})</button>
        <button type="button" role="tab" aria-selected={tab === 'done'} onClick={() => setParams({ tab: 'done' })}>{t('nav.completed')}</button>
      </div>
      {tab === 'pending' ? <>
        {!pendingCount && <p className="muted center">{t('tasks.none')}</p>}
        {d.corrections.length > 0 && <Section title={<span className="tone-bad">{t('home.corrections')}</span>}><ul className="list">{d.corrections.map((v: any) => <DraftItem key={v.id} v={v} />)}</ul></Section>}
        {(d.overdue_followups.length + d.today_followups.length) > 0 && <Section title={t('c.followups_due')}><ul className="list">{[...d.overdue_followups, ...d.today_followups].map((f: any) => <FollowupItem key={f.id} f={f} />)}</ul></Section>}
        {d.drafts.length > 0 && <Section title={t('nav.drafts')}><ul className="list">{d.drafts.map((v: any) => <DraftItem key={v.id} v={v} />)}</ul></Section>}
      </> : <>
        <Section title={t('c.visits_completed')}>
          {!d.completed.length ? <p className="muted">{t('v.none')}</p> : <ul className="list">{d.completed.map((v: any) => (
            <li key={v.id} className="item"><Link to={`/visits/${v.id}`}><b>{v.restaurant_name}</b><span className="muted">{v.reference} · {when(v.submitted_at)}</span>{v.review_note && <span className="small pre">{v.review_note}</span>}</Link>
              <Badge value={v.review_status} options={REVIEW_STATUS} tone={reviewTone(v.review_status)} /></li>
          ))}</ul>}
        </Section>
        <Section title={t('cust.followups')}>
          {!d.done_followups.length ? <p className="muted">{t('v.none')}</p> : <ul className="list">{d.done_followups.map((f: any) => <li key={f.id} className="item"><Link to={`/customers/${f.customer_id}`}><b>{f.restaurant_name}</b><span className="muted">{day(f.done_at)} · {f.outcome}</span></Link></li>)}</ul>}
        </Section>
      </>}
      <Section title={t('nav.notifications')} actions={notes.data?.unread ? <button type="button" onClick={() => api('/notifications/read', {}).then(notes.reload)}>{t('tasks.markRead')}</button> : undefined}>
        {!notes.data ? <Loading error={notes.error} /> : !notes.data.rows.length ? <p className="muted">{t('v.none')}</p> : <ul className="list">
          {notes.data.rows.slice(0, 20).map((n: any) => {
            const visit = /^\/visits\/(\d+)/.exec(n.link)?.[1];
            const cust = /^\/customers\/(\d+)/.exec(n.link)?.[1];
            const body = <><b className={n.read_at ? '' : 'unread'}>{lang === 'bn' ? n.message_bn : n.message_en}</b><span className="muted small">{when(n.created_at)}</span></>;
            return <li key={n.id} className="item">{visit ? <Link to={`/visits/${visit}`}>{body}</Link> : cust ? <Link to={`/customers/${cust}`}>{body}</Link> : <span className="col">{body}</span>}</li>;
          })}
        </ul>}
      </Section>
    </>
  );
}
