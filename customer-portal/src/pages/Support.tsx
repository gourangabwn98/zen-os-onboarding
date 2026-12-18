import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PRIORITY, TICKET_CATEGORY, TICKET_STATUS, labelOf } from '../../../shared/core';
import { api, useLoad } from '../api';
import { useT } from '../i18n';
import { Card, Empty, ErrorBox, Fields, Loading, Uploader, useAction, when } from '../ui';

const NEW_FIELDS = [
  { key: 'title', label: ['Subject', 'বিষয়'] as const, type: 'text' as const, required: true },
  { key: 'category', label: ['Category', 'ধরন'] as const, type: 'select' as const, options: TICKET_CATEGORY, required: true },
  { key: 'priority', label: ['Priority', 'গুরুত্ব'] as const, type: 'select' as const, options: PRIORITY },
  { key: 'description', label: ['Describe the problem', 'সমস্যা লিখুন'] as const, type: 'textarea' as const, required: true },
];
const tone = (s: string) => (['resolved', 'closed'].includes(s) ? 'good' : s === 'waiting_customer' ? 'warn' : 'violet');

export function Support() {
  const { t, tl } = useT();
  const { data, error, reload } = useLoad<any[]>('/c/tickets', { cache: true });
  const kb = useLoad<any[]>('/c/kb', { cache: true });
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Record<string, any>>({ priority: 'medium', category: 'other' });
  const create = useAction();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const fb = useAction();
  const [thanks, setThanks] = useState(false);
  return <div className="fade">
    <div className="savebar"><h1>{t('sup.title')}</h1><button type="button" className="primary" onClick={() => setOpen(!open)}>＋ {t('sup.new')}</button></div>
    {open && <Card title={t('sup.new')}>
      <form onSubmit={(e) => { e.preventDefault(); create.run(async () => { await api('/c/tickets', v); setOpen(false); setV({ priority: 'medium', category: 'other' }); reload(); }); }}>
        <Fields prefix="tk" fields={NEW_FIELDS as any} values={v} onChange={(k, x) => setV((s) => ({ ...s, [k]: x }))} errors={create.error?.details} />
        <ErrorBox error={create.error} />
        <button type="submit" className="primary block" disabled={create.busy}>{t('sup.create')}</button>
      </form>
    </Card>}
    <div className="grid2">
      <Card title={`💬 ${t('sup.mine')}`}>
        {!data ? <Loading error={error} /> : !data.length ? <Empty icon="🎧" text={t('sup.none')} /> : data.map((tk) => <Link key={tk.id} to={`/support/${tk.id}`} className="action">
          <span className="chip" aria-hidden>#{tk.id}</span><span className="grow"><b>{tk.title}</b><span className="muted small"> {when(tk.created_at)}</span></span><span className={`badge ${tone(tk.status)}`}>{tl(labelOf(TICKET_STATUS, tk.status))}</span></Link>)}
      </Card>
      <Card title={`📚 ${t('sup.kb')}`} className="kb">
        {kb.data?.map((a) => <details key={a.key}><summary>{tl(a.title)}</summary><p className="muted" style={{ paddingBottom: 10 }}>{tl(a.body)}</p></details>)}
      </Card>
    </div>
    <Card title={`⭐ ${t('sup.feedback')}`}>
      {thanks ? <div className="alert good">🙏 {t('sup.thanks')}</div> : <form onSubmit={(e) => { e.preventDefault(); fb.run(async () => { await api('/c/feedback', { rating: stars, comment }); setThanks(true); }); }}>
        <div className="stars" role="radiogroup" aria-label={t('sup.feedback')}>{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={stars === n} aria-pressed={stars >= n} onClick={() => setStars(n)} aria-label={`${n}`}>★</button>)}</div>
        <textarea rows={2} style={{ marginTop: 10 }} value={comment} onChange={(e) => setComment(e.target.value)} aria-label={t('prop.note')} placeholder="…" />
        <ErrorBox error={fb.error} />
        <button type="submit" className="primary" style={{ marginTop: 10 }} disabled={!stars || fb.busy}>{t('sup.send')}</button>
      </form>}
    </Card>
  </div>;
}

export function TicketView() {
  const { t, tl } = useT();
  const { id } = useParams();
  const { data: tk, error, reload } = useLoad(`/c/tickets/${id}`);
  const [msg, setMsg] = useState('');
  const [reason, setReason] = useState('');
  const send = useAction(), reopen = useAction();
  if (!tk) return <><Link to="/support">← {t('common.back')}</Link><Loading error={error} onRetry={reload} /></>;
  return <div className="fade">
    <Link to="/support">← {t('common.back')}</Link>
    <h1 style={{ marginTop: 8 }}>#{tk.id} · {tk.title}</h1>
    <p><span className={`badge ${tone(tk.status)}`}>{tl(labelOf(TICKET_STATUS, tk.status))}</span> <span className="muted small">{tl(labelOf(TICKET_CATEGORY, tk.category))} · {when(tk.created_at)}</span></p>
    {tk.resolution && <div className="alert good"><b>{t('sup.resolution')}:</b> <span className="pre">{tk.resolution}</span></div>}
    <Card><div className="chat">{tk.messages.map((m: any) => <div key={m.id} className={`bubble ${m.from === 'you' ? 'you' : ''}`}><span className="pre">{m.body}</span><small>{m.from === 'you' ? t('sup.you') : `${t('sup.team')} · ${m.author}`} · {when(m.created_at)}</small></div>)}</div>
      {tk.files.length > 0 && <div style={{ marginTop: 12 }}>{tk.files.map((f: any) => <a key={f.id} className="doc" href={`/api/c/files/${f.id}`}><span className="ficon">FILE</span><span className="grow">{f.filename}</span>⬇</a>)}</div>}
    </Card>
    {tk.status !== 'closed' && tk.status !== 'resolved' && <Card>
      <form onSubmit={(e) => { e.preventDefault(); send.run(async () => { await api(`/c/tickets/${tk.id}/messages`, { body: msg }); setMsg(''); reload(); }); }}>
        <div className="field"><label htmlFor="reply">{t('sup.reply')}</label><textarea id="reply" rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} required /></div>
        <ErrorBox error={send.error} />
        <button type="submit" className="primary" style={{ marginTop: 10 }} disabled={send.busy}>{t('sup.send')}</button>
      </form>
      <div style={{ marginTop: 12 }}><Uploader category="support" label={['Attach a screenshot', 'Screenshot যোগ করুন']} path={`/c/tickets/${tk.id}/attachments`} onDone={reload} /></div>
    </Card>}
    {tk.can_reopen && <Card title={t('sup.reopen')}>
      <form onSubmit={(e) => { e.preventDefault(); reopen.run(async () => { await api(`/c/tickets/${tk.id}/reopen`, { reason }); reload(); }); }}>
        <div className="field"><label htmlFor="why">{t('sup.reason')}</label><textarea id="why" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
        <ErrorBox error={reopen.error} />
        <button type="submit" style={{ marginTop: 10 }} disabled={reopen.busy}>{t('sup.reopen')}</button>
      </form>
    </Card>}
  </div>;
}
