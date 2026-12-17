import { useCallback, useEffect, useRef, useState } from 'react';
import { REQ_SECTIONS, REQ_STATUS, allErrors, sectionState, type ReqData } from '../../../shared/customerreq';
import { labelOf } from '../../../shared/core';
import { api, ApiError, useLoad } from '../api';
import { useT } from '../i18n';
import { Card, ErrorBox, Fields, Loading, Uploader, when } from '../ui';

export function Requirements() {
  const { data, error, reload } = useLoad('/c/requirements', { refreshOnShow: false });
  if (!data) return <Loading error={error} onRetry={reload} />;
  return <Workspace key={`${data.rev}-${data.status}`} initial={data} reload={reload} />;
}

function Workspace({ initial, reload }: { initial: any; reload(): void }) {
  const { t, tl } = useT();
  const [data, setData] = useState<ReqData>(() => ({ ...Object.fromEntries(REQ_SECTIONS.map((s) => [s.key, {}])), ...initial.data }));
  const [rev, setRev] = useState<number>(initial.rev);
  const [idx, setIdx] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [save, setSave] = useState<{ state: 'idle' | 'saving' | 'saved' | 'error' | 'stale'; at?: string; error?: ApiError }>({ state: 'idle', at: initial.updated_at });
  const [review, setReview] = useState(false);
  const [submitErr, setSubmitErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = ['draft', 'changes_requested'].includes(initial.status);
  const latest = useRef({ data, rev, dirty }); latest.current = { data, rev, dirty };
  const section = REQ_SECTIONS[idx];

  const doSave = useCallback(async () => {
    const cur = latest.current;
    setSave({ state: 'saving' });
    try {
      const r = await api('/c/requirements', { rev: cur.rev, data: cur.data }, 'PUT');
      setRev(r.rev); if (latest.current.data === cur.data) setDirty(false);
      setSave({ state: 'saved', at: r.saved_at });
      return true;
    } catch (e) { const err = e as ApiError; setSave({ state: err.status === 409 ? 'stale' : 'error', error: err }); return false; }
  }, []);
  useEffect(() => { if (!dirty || !editable || save.state === 'saving' || save.state === 'stale') return; const id = setTimeout(doSave, 2500); return () => clearTimeout(id); }, [dirty, data, editable, doSave, save.state]);
  useEffect(() => { const w = (e: BeforeUnloadEvent) => { if (latest.current.dirty) { e.preventDefault(); e.returnValue = ''; } }; window.addEventListener('beforeunload', w); return () => window.removeEventListener('beforeunload', w); }, []);

  const set = (k: string, v: any) => { setData((d) => ({ ...d, [section.key]: { ...(d[section.key] ?? {}), [k]: v } })); setDirty(true); };
  const go = async (i: number) => { if (dirty && editable && !(await doSave())) return; setIdx(i); setReview(false); window.scrollTo(0, 0); };
  const errors = allErrors(data);
  const submit = async () => {
    setBusy(true); setSubmitErr(null);
    try { if (dirty && !(await doSave())) return; await api('/c/requirements/submit', { rev: latest.current.rev }); reload(); }
    catch (e) { setSubmitErr(e as ApiError); } finally { setBusy(false); }
  };

  return <div className="fade">
    <h1>{t('req.title')}</h1>
    <p className="muted">{t('req.sub')}</p>
    <p style={{ marginTop: 8 }}><span className={`badge ${initial.status === 'approved' ? 'good' : initial.status === 'changes_requested' ? 'bad' : initial.status === 'submitted' ? 'violet' : 'warn'}`}>{tl(labelOf(REQ_STATUS, initial.status))}</span>{initial.version ? <span className="muted small"> · v{initial.version}</span> : null}</p>
    {initial.status === 'changes_requested' && <div className="alert warn"><b>{t('req.changes')}</b><span className="pre">{initial.review_note}</span></div>}
    {initial.status === 'submitted' && <div className="alert info">⏳ {t('req.submitted')}</div>}
    {initial.status === 'approved' && <div className="alert good">✅ {t('req.approved')}</div>}

    <div className="stepper" role="tablist">
      {REQ_SECTIONS.map((s, i) => { const st = sectionState(s.key, data); return <button key={s.key} type="button" role="tab" aria-current={!review && i === idx ? 'step' : undefined} onClick={() => go(i)}><span className={`st ${st}`} aria-label={t(st === 'complete' ? 'req.complete' : st === 'pending' ? 'req.pending' : 'req.empty')} />{tl(s.title)}</button>; })}
      <button type="button" aria-current={review ? 'step' : undefined} onClick={async () => { if (dirty && editable) await doSave(); setReview(true); }}>✅ {t('req.review')}</button>
    </div>

    {!review ? <Card title={tl(section.title)}>
      <p className="muted small">💡 {tl(section.hint)}</p>
      <Fields prefix={section.key} fields={section.fields} values={data[section.key]} onChange={set} errors={errors[section.key] as any} disabled={!editable} />
      {section.uploads && <><h3>{t('req.uploads')}</h3>
        {initial.uploads.filter((u: any) => u.category === section.uploads!.category).map((u: any) => <div key={u.id} className="doc"><span className="ficon">{u.filename.split('.').pop()?.toUpperCase()}</span><span className="grow"><b>{u.filename}</b><span className="muted small"> · {when(u.uploaded_at)}</span></span><a className="btn" href={`/api/c/files/${u.id}`}>⬇</a></div>)}
        {editable && <Uploader category={section.uploads.category} label={section.uploads.label} onDone={reload} />}</>}
    </Card> : <Card title={`✅ ${t('req.review')}`}>
      {REQ_SECTIONS.map((s) => <div key={s.key}><h3>{tl(s.title)} <span className={`badge ${sectionState(s.key, data) === 'complete' ? 'good' : 'warn'}`}>{t(sectionState(s.key, data) === 'complete' ? 'req.complete' : 'req.pending')}</span></h3>
        <dl style={{ margin: 0 }}>{s.fields.filter((f) => String(data[s.key]?.[f.key] ?? '').trim()).map((f) => <div key={f.key} style={{ padding: '4px 0' }}><dt className="muted small">{tl(f.label)}</dt><dd style={{ margin: 0 }} className="pre">{f.options ? tl(labelOf(f.options, data[s.key][f.key])) : f.type === 'tri' ? t(data[s.key][f.key] === 'yes' ? 'common.yes' : data[s.key][f.key] === 'no' ? 'common.no' : 'common.notSure') : String(data[s.key][f.key])}</dd></div>)}</dl></div>)}
      {Object.keys(errors).length > 0 && <div className="alert warn"><b>{t('req.missing')}</b><span>{Object.keys(errors).map((k) => tl(REQ_SECTIONS.find((s) => s.key === k)!.title)).join(' · ')}</span></div>}
      <ErrorBox error={submitErr} />
      {editable && <button type="button" className="primary big block" disabled={busy || Object.keys(errors).length > 0} onClick={submit}>{t('req.submit')} →</button>}
    </Card>}

    {initial.versions.length > 0 && <Card title={t('req.versions')}><ul className="list">{initial.versions.map((v: any) => <li key={v.version} className="item"><span className="grow"><b>v{v.version}</b><span className="muted small">{when(v.submitted_at)} · {v.submitted_by_name}</span></span></li>)}</ul></Card>}

    {editable && <div className="sticky-actions" role="status" aria-live="polite">
      <button type="button" onClick={() => go(Math.max(0, idx - 1))} disabled={idx === 0 && !review}>← {t('req.prev')}</button>
      <span className="small center" style={{ alignSelf: 'center', flex: 1.4 }}>
        {save.state === 'saving' ? t('req.saving') : save.state === 'error' ? <>{t('req.failed')} <button type="button" className="link" onClick={doSave}>{t('req.retry')}</button></>
          : save.state === 'stale' ? <>{t('req.stale')} <button type="button" className="link" onClick={reload}>{t('req.reload')}</button></>
          : dirty ? t('req.unsaved') : <>✓ {t('req.saved')}</>}
      </span>
      {review ? <span /> : <button type="button" className="primary" onClick={() => (idx === REQ_SECTIONS.length - 1 ? (doSave(), setReview(true)) : go(idx + 1))}>{t('req.next')} →</button>}
    </div>}
  </div>;
}
