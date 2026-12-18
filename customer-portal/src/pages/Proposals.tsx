import { useState } from 'react';
import { QUOTE_STATUS, CRD_STATUS, labelOf } from '../../../shared/core';
import { api, useLoad } from '../api';
import { useT } from '../i18n';
import { Card, Empty, ErrorBox, Loading, day, inr, useAction, when } from '../ui';

function Respond({ path, onDone }: { path: string; onDone(): void }) {
  const { t } = useT();
  const [decision, setDecision] = useState<'approve' | 'revise' | 'reject' | null>(null);
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  return <div style={{ marginTop: 12 }}>
    <div className="seg full" role="radiogroup">{(['approve', 'revise', 'reject'] as const).map((d) => <button key={d} type="button" role="radio" aria-checked={decision === d} aria-pressed={decision === d} onClick={() => setDecision(d)}>{t(d === 'approve' ? 'prop.approve' : d === 'revise' ? 'prop.revise' : 'prop.reject')}</button>)}</div>
    {decision && <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api(path, { decision, note }); onDone(); }); }} style={{ marginTop: 10, display: 'grid', gap: 10 }}>
      <div className="field"><label htmlFor={`n-${path}`}>{t('prop.note')}{decision !== 'approve' && <b className="req"> *</b>}</label><textarea id={`n-${path}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} required={decision !== 'approve'} /></div>
      <p className="muted small">🔒 {t('prop.legal')}</p>
      <ErrorBox error={error} />
      <button type="submit" className="primary" disabled={busy}>{t('prop.send')}</button>
    </form>}
  </div>;
}

export function Proposals() {
  const { t, tl, lang } = useT();
  const { data, error, reload } = useLoad('/c/proposals', { cache: true });
  if (!data) return <Loading error={error} onRetry={reload} />;
  const decided = (r: any) => r && <div className="alert info">✔ {t('prop.responded')}: <b>{r.decision}</b> · {when(r.created_at)}{r.note ? ` — ${r.note}` : ''}</div>;
  return <div className="fade">
    <h1>{t('prop.title')}</h1>
    {!data.quotations.length && !data.specifications.length && <Card><Empty icon="📄" text={t('prop.none')} /></Card>}
    {data.specifications.length > 0 && <><h3>{t('prop.specs')}</h3>{data.specifications.map((s: any) => <Card key={s.id} title={`${s.content?.project_title ?? 'Specification'} · v${s.version}`} actions={<span className={`badge ${s.status === 'approved' ? 'good' : 'warn'}`}>{tl(labelOf(CRD_STATUS, s.status))}</span>}>
      {s.content?.solution && <p className="pre">{s.content.solution}</p>}
      {s.content?.exclusions && <p className="muted small pre">{s.content.exclusions}</p>}
      {decided(s.response) || (s.status === 'customer_review' && <Respond path={`/c/specifications/${s.id}/respond`} onDone={reload} />)}
    </Card>)}</>}
    {data.quotations.length > 0 && <><h3>{t('prop.quotes')}</h3>{data.quotations.map((q: any) => <Card key={q.id} className="hover" title={`${q.number} · v${q.version}`} actions={<span className={`badge ${q.status === 'accepted' ? 'good' : ['rejected', 'expired'].includes(q.status) ? 'bad' : 'violet'}`}>{tl(labelOf(QUOTE_STATUS, q.status))}</span>}>
      <p><b>{q.title}</b></p>
      <div className="savebar"><span className="muted">{t('prop.valid')}: {day(q.valid_until)}</span><span>{t('prop.total')}: <span className="money">{inr(q.total)}</span></span></div>
      <ul className="list" style={{ marginTop: 8 }}>{q.items.slice(0, 8).map((it: any, i: number) => <li key={i} className="item"><span className="grow">{it.desc}</span><span className="money">{inr(it.qty * it.unit_price)}</span></li>)}</ul>
      {q.timeline && <p className="muted small">⏱ {q.timeline}</p>}
      <a className="btn" href={`/api/c/quotations/${q.id}/pdf?lang=${lang}`} target="_blank" rel="noreferrer" style={{ marginTop: 8 }}>📄 {t('prop.pdf')}</a>
      {decided(q.response) || (['sent', 'viewed', 'negotiation'].includes(q.status) && !q.superseded && <Respond path={`/c/quotations/${q.id}/respond`} onDone={reload} />)}
    </Card>)}</>}
  </div>;
}
