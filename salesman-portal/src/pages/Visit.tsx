/**
 * The guided customer visit: one step at a time, saved to the shared backend.
 * A step is shown as Completed only after the server saved it and confirmed nothing required is missing.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BUSINESS_CATEGORIES, CUSTOM_REQ_FIELDS, MODULES, MODULE_FIELDS, NEED, PRINTER_FIELDS, labelOf, type Field, type L } from '../../../shared/core';
import { discoveryFor, isFood } from '../../../shared/playbook';
import { Icon } from '../icons';
import { Playbook } from './Help';
import {
  ANDROID_FIELDS, BUSINESS_FIELDS, CONFIRM_FIELDS, CONFIRM_VISIT_FIELDS, CUSTOM_EXTRA, DATA_STEPS, GUIDES, INTRO_CHECKS, INTRO_CUSTOMER_FIELDS, INTRO_VISIT_FIELDS,
  PRINTING_FIELDS, PROBLEM_OPTIONS, PROBLEM_TEXT, REVIEW_STATUS, STEP_KEYS, TECH_FIELDS, progress, stepProblems, stepStatus,
  type PortalData, type StepKey, type StepProblem, type Steps,
} from '../../../shared/salesportal';
import { api, ApiError, useLoad } from '../api';
import { useT } from '../i18n';
import { Badge, ErrorBox, Fields, Loading, Photos, Progress, Sheet, StepBadge, day, useMe, when, type Errors } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;
/** The discovery template depends on the customer's category (empty = restaurant, the original questions). */
const withKind = (d: PortalData, cust: Record<string, any>): PortalData => ({ ...d, profile: { ...(d.profile ?? {}), business_kind: cust.business_category || undefined } });

export function VisitWizard() {
  const { id } = useParams();
  const { data, error, reload } = useLoad(`/sp/visits/${id}`, { refreshOnShow: false });
  const { t } = useT();
  if (!data) return <><Link to="/" className="back">← {t('common.back')}</Link>{error?.status === 404 ? <p className="muted">{t('common.notFound')}</p> : <Loading error={error} onRetry={reload} />}</>;
  return <Wizard key={`${data.id}-${data.version}-${data.status}`} visit={data} reload={reload} />;
}

type Save = { state: 'idle' | 'saving' | 'saved' | 'error' | 'stale'; at?: string; error?: ApiError | null };
const errorsFor = (list: StepProblem[], index?: number | string): Errors => Object.fromEntries(list.filter((p) => p.index === index).map((p) => [p.field, p.problem]));

function Wizard({ visit, reload }: { visit: any; reload(): void }) {
  const { t, tl } = useT();
  const me = useMe();
  const nav = useNavigate();
  const editable = visit.status === 'draft' && visit.employee_id === me.id && visit.customer.assigned_to === me.id;
  const [data, setData] = useState<PortalData>(() => ({ info: {}, portal: {}, printers: [], custom: [], modules: {}, ...visit.data }));
  const [cust, setCust] = useState<Record<string, any>>(() => ({ ...visit.customer }));
  const [steps, setSteps] = useState<Steps>(visit.steps ?? {});
  const [version, setVersion] = useState<number>(visit.version);
  const [photos, setPhotos] = useState<any[]>(visit.photos);
  const firstOpen = useMemo(() => {
    const i = STEP_KEYS.findIndex((k) => stepStatus(visit.steps, k) === 'needs_attention');
    if (i >= 0) return i;
    const j = STEP_KEYS.findIndex((k) => stepStatus(visit.steps, k) !== 'completed');
    return j < 0 ? 0 : j;
  }, [visit.steps]);
  const [idx, setIdx] = useState(editable ? firstOpen : STEP_KEYS.length - 2);
  const key = STEP_KEYS[idx];
  const [dirty, setDirty] = useState(false);
  const [save, setSave] = useState<Save>({ state: 'idle', at: visit.updated_at });
  const [tried, setTried] = useState<Partial<Record<StepKey, boolean>>>({});
  const [serverCustErrors, setServerCustErrors] = useState<Errors>({});
  const [showGuide, setShowGuide] = useState(() => stepStatus(visit.steps, STEP_KEYS[firstOpen]) === 'not_started');
  const [showAll, setShowAll] = useState(false);
  const [done, setDone] = useState<{ reference: string; followup: string | null } | null>(null);
  const [playbook, setPlaybook] = useState(false);
  const latest = useRef({ data, cust, version, dirty });
  latest.current = { data, cust, version, dirty };

  const change = (fn: (d: PortalData) => PortalData) => { setData((d) => fn(structuredClone(d))); setDirty(true); };
  const setPart = (part: keyof PortalData, k: string, v: any) => change((d) => ({ ...d, [part]: { ...((d as any)[part] ?? {}), [k]: v } }));
  const setPortal = (part: string, k: string, v: any) => change((d) => ({ ...d, portal: { ...(d.portal ?? {}), [part]: { ...(d.portal?.[part] ?? {}), [k]: v } } }));

  /** Saves the current step. Returns the new step status, or null when the save failed. */
  const saveStep = useCallback(async (k: StepKey, complete: boolean): Promise<string | null> => {
    if (k === 'submit' || !editable) return null;
    const cur = latest.current;
    setSave({ state: 'saving' });
    try {
      const r = await api(`/sp/visits/${visit.id}/steps/${k}`, { data: cur.data, customer: k === 'intro' ? cur.cust : undefined, complete, version: cur.version }, 'PUT');
      setVersion(r.version); setSteps(r.steps); setServerCustErrors({});
      if (latest.current.data === cur.data && latest.current.cust === cur.cust) setDirty(false);
      setSave({ state: 'saved', at: r.saved_at });
      return r.status;
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409 && err.details?.reason === 'stale') setSave({ state: 'stale', error: err });
      else setSave({ state: 'error', error: err });
      if (err.details?.customer) setServerCustErrors(err.details.customer);
      return null;
    }
  }, [editable, visit.id]);

  // Quiet autosave a few seconds after the last change.
  useEffect(() => {
    if (!dirty || !editable || save.state === 'saving' || save.state === 'stale') return;
    const timer = setTimeout(() => saveStep(key, false), 4000);
    return () => clearTimeout(timer);
  }, [dirty, data, cust, key, editable, saveStep, save.state]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (latest.current.dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const go = async (to: number) => {
    if (to < 0 || to >= STEP_KEYS.length) return;
    if (dirty && editable && (await saveStep(key, false)) === null) return;
    setIdx(to); setShowAll(false); setShowGuide(stepStatus(steps, STEP_KEYS[to]) === 'not_started'); window.scrollTo(0, 0);
  };
  const complete = async () => {
    setTried((s) => ({ ...s, [key]: true }));
    const status = await saveStep(key, true);
    if (status === 'completed') { const to = Math.min(idx + 1, STEP_KEYS.length - 1); setIdx(to); setShowGuide(true); window.scrollTo(0, 0); }
  };
  const leave = async () => { if (dirty && editable) await saveStep(key, false); nav(`/customers/${visit.customer.id}`); };

  const problems = key === 'submit' ? [] : stepProblems(key, withKind(data, cust), cust);
  const showProblems = !!tried[key] || stepStatus(steps, key) === 'needs_attention';
  const errs = showProblems ? errorsFor(problems) : {};
  const prog = progress(steps);
  const guide = GUIDES[key];
  const stepNote = steps[key]?.note;

  if (done) return (
    <div className="card success">
      <div className="big-check" aria-hidden>✓</div>
      <h1>{t('v.submitted')}</h1>
      <p>{t('v.reference')}: <b className="ref">{done.reference}</b></p>
      <p className="muted">{visit.customer.restaurant_name}</p>
      {done.followup && <p>{t('v.followupCreated')}: <b>{day(done.followup)}</b></p>}
      <div className="card flat" style={{ textAlign: 'left' }}>
        <b>{tl(L2('What happens next', 'এরপর কী হবে'))}</b>
        <ol className="steps-ol">
          <li>{tl(L2('Admin reviews your visit. You get a notification when it is approved or needs a correction.', 'Admin আপনার visit review করবেন। অনুমোদন বা সংশোধন হলে notification পাবেন।'))}</li>
          <li>{tl(L2('Pre-Sales prepares the requirement document (CRD) from your answers.', 'আপনার উত্তর থেকে Pre-Sales চাহিদার document (CRD) তৈরি করবেন।'))}</li>
          <li>{tl(L2('Meanwhile, keep the follow-up date you agreed with the customer.', 'এর মধ্যে গ্রাহকের সঙ্গে ঠিক করা follow-up-এর তারিখ মেনে চলুন।'))}</li>
        </ol>
      </div>
      <div className="actions"><Link className="button primary big" to="/">{t('v.backHome')}</Link><Link className="button" to={`/customers/${visit.customer.id}`}>{visit.customer.restaurant_name}</Link></div>
    </div>
  );

  return (
    <div className="wizard">
      <div className="wtop vhead">
        <div className="who">
          <button type="button" className="back" onClick={leave}><Icon name="left" size="sm" />{editable ? tl(L2('Save & exit', 'Save করে বেরোন')) : tl(L2('Back', 'ফিরুন'))}</button>
          <button type="button" className="soft" onClick={() => setPlaybook(true)}><Icon name="book" size="sm" />{tl(L2('Sales playbook', 'Sales playbook'))}</button>
        </div>
        <div className="hstack" style={{ marginTop: 4 }}><b className="grow">{visit.customer.restaurant_name}</b><span className="xs muted">{day(visit.created_at)}</span></div>
        <div className="row"><span className="small">{t('v.overall')}: <b>{prog.percent}%</b></span><Progress percent={prog.percent} label={t('v.overall')} /></div>
        <div className="dots" aria-hidden>{STEP_KEYS.map((k, i) => <button key={k} type="button" tabIndex={-1} className={stepStatus(steps, k)} aria-current={i === idx ? 'step' : undefined} onClick={() => go(i)} title={tl(GUIDES[k].title)} />)}</div>
        <button type="button" className="steps-toggle" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {t('v.step')} {idx + 1} {t('v.of')} {STEP_KEYS.length}: <b>{tl(guide.title)}</b> <StepBadge status={stepStatus(steps, key)} /> <span aria-hidden>{showAll ? '▴' : '▾'}</span>
        </button>
        {showAll && <ol className="steplist" aria-label={t('v.progress')}>
          {STEP_KEYS.map((k, i) => <li key={k}><button type="button" aria-current={i === idx ? 'step' : undefined} onClick={() => go(i)}><span>{i + 1}. {tl(GUIDES[k].title)}</span><StepBadge status={stepStatus(steps, k)} /></button></li>)}
        </ol>}
      </div>

      {visit.review_status === 'correction_requested' && <div className="alert bad"><b>{t('v.correction')}</b><p className="pre">{visit.review_note}</p></div>}
      {stepNote && stepStatus(steps, key) === 'needs_attention' && <div className="alert warn pre">{stepNote}</div>}
      {!editable && <div className="alert info">{t('v.readOnly')} {visit.reference && <>· {visit.reference}</>} {visit.review_status !== 'not_submitted' && <Badge value={visit.review_status} options={REVIEW_STATUS} />}</div>}

      <details className="guide" open={showGuide} onToggle={(e) => setShowGuide((e.target as HTMLDetailsElement).open)}>
        <summary><Icon name="help" size="sm" />{t('v.guide')}</summary>
        <dl>
          <dt>{t('g.what')}</dt><dd>{tl(guide.what)}</dd>
          <dt>{t('g.why')}</dt><dd>{tl(guide.why)}</dd>
          <dt>{t('g.ask')}</dt><dd className="say">{tl(guide.ask)}</dd>
          <dt>{t('g.enter')}</dt><dd>{tl(guide.enter)}</dd>
          <dt>{t('g.check')}</dt><dd>{tl(guide.check)}</dd>
        </dl>
      </details>

      <section className="card step">
        <h2>{idx + 1}. {tl(guide.title)}</h2>
        <StepBody k={key} data={data} cust={cust} setCust={(k, v) => { setCust((c) => ({ ...c, [k]: v })); setDirty(true); }} setPart={setPart} setPortal={setPortal} change={change}
          errs={{ ...errs, ...serverCustErrors }} problems={showProblems ? problems : []} editable={editable} visit={visit} photos={photos}
          reloadPhotos={() => api(`/sp/visits/${visit.id}`).then((v) => setPhotos(v.photos)).catch(() => {})} steps={steps} go={go}
          submitted={(r) => { setDirty(false); setDone(r); }} version={version} onStale={() => setSave({ state: 'stale' })} />
        {showProblems && problems.length > 0 && <div className="alert bad" role="alert"><b>{t('v.fix')}</b><ul>{problems.map((p, i) => <li key={i}>{tl(p.label)}{p.index !== undefined && typeof p.index === 'number' ? ` (#${p.index + 1})` : p.index ? ` (${tl(labelOf(MODULES, p.index))})` : ''}</li>)}</ul></div>}
      </section>

      {editable && <div className="savebar" role="status" aria-live="polite">
        {save.state === 'saving' ? <span className="muted">{t('v.saving')}</span>
          : save.state === 'error' ? <span className="tone-bad">{t('v.saveFailed')} <button type="button" className="link" onClick={() => saveStep(key, false)}>{t('v.retry')}</button></span>
          : save.state === 'stale' ? <span className="tone-bad">{t('v.stale')} <button type="button" className="link" onClick={reload}>{t('v.reload')}</button></span>
          : dirty ? <span className="muted">{t('v.unsaved')}</span>
          : <span className="tone-good">✓ {t('v.saved')} {save.at ? when(save.at) : ''}</span>}
      </div>}
      {save.state === 'error' && <ErrorBox error={save.error} />}

      <nav className="stepnav">
        <button type="button" onClick={() => go(idx - 1)} disabled={idx === 0}>← {t('v.prev')}</button>
        {editable && key !== 'submit' && <button type="button" onClick={() => saveStep(key, false)} disabled={save.state === 'saving' || save.state === 'stale'}>{t('v.save')}</button>}
        {editable && key !== 'submit'
          ? <button type="button" className="primary" onClick={complete} disabled={save.state === 'saving' || save.state === 'stale'}>{t('v.complete')} ✓</button>
          : <button type="button" onClick={() => go(idx + 1)} disabled={idx === STEP_KEYS.length - 1}>{t('v.next')} →</button>}
      </nav>
      {playbook && <Sheet title={tl(L2('Sales playbook', 'Sales playbook'))} onClose={() => setPlaybook(false)}><p className="muted small">{tl(labelOf(BUSINESS_CATEGORIES, cust.business_category || 'restaurant'))}</p><Playbook category={cust.business_category || 'restaurant'} /></Sheet>}
    </div>
  );
}

interface BodyProps {
  k: StepKey; data: PortalData; cust: Record<string, any>; setCust(k: string, v: any): void; setPart(part: keyof PortalData, k: string, v: any): void; setPortal(part: string, k: string, v: any): void;
  change(fn: (d: PortalData) => PortalData): void; errs: Errors; problems: StepProblem[]; editable: boolean; visit: any; photos: any[]; reloadPhotos(): void; steps: Steps; go(i: number): void;
  submitted(r: { reference: string; followup: string | null }): void; version: number; onStale(): void;
}

function StepBody(p: BodyProps) {
  const { t, tl } = useT();
  const { k, data, editable: ed } = p;
  const photos = (label: string) => <Photos customerId={p.visit.customer.id} visitId={p.visit.id} label={label} photos={p.photos} onAdded={p.reloadPhotos} disabled={!ed} />;
  switch (k) {
    case 'intro': return <>
      <Fields prefix="intro" disabled={!ed} fields={INTRO_CUSTOMER_FIELDS.map((f) => (['restaurant_name', 'phone', 'city'].includes(f.key) ? { ...f, required: true } : f))} values={p.cust} onChange={p.setCust} errors={p.errs} labels={{ maps_url: ['Location (Google Maps link)', 'Location (Google Maps link)'] }} />
      {ed && <LocationButton onFound={(url) => p.setCust('maps_url', url)} />}
      <Fields prefix="info" disabled={!ed} fields={INTRO_VISIT_FIELDS} values={data.info} onChange={(key, v) => p.setPart('info', key, v)} errors={p.errs} />
      <h3>{t('v.checklist')}</h3>
      <Fields prefix="chk" disabled={!ed} fields={INTRO_CHECKS} values={data.portal?.intro} onChange={(key, v) => p.setPortal('intro', key, v)} errors={p.errs} />
    </>;
    case 'business': return <Business {...p} />;
    case 'problems': {
      const pr = data.portal?.problems ?? {};
      return <>
        <Fields prefix="prob" disabled={!ed} fields={PROBLEM_OPTIONS} values={pr} onChange={(key, v) => p.setPortal('problems', key, v)} errors={p.errs} />
        <Fields prefix="prob" disabled={!ed} fields={pr.other === 'yes' ? PROBLEM_TEXT : PROBLEM_TEXT.slice(1)} values={pr} onChange={(key, v) => p.setPortal('problems', key, v)} errors={p.errs} />
      </>;
    }
    case 'tech': return <>
      <div className="alert info">{tl(['Record what the customer really has. A desktop is NOT required.', 'গ্রাহকের যা আছে তাই লিখুন। Desktop থাকতেই হবে এমন নয়।'])}</div>
      <Fields prefix="tech" disabled={!ed} fields={TECH_FIELDS} values={data.tech} onChange={(key, v) => p.setPart('tech', key, v)} errors={p.errs} labels={{ os: ['Device specifications (model, operating system)', 'Device-এর specification (model, operating system)'] }} />
      {photos('tech')}
    </>;
    case 'modules': return <Modules {...p} />;
    case 'printers': return <Printers {...p} photoBlock={photos('printers')} />;
    case 'android': return <>
      <div className="alert warn">{tl(GUIDES.android.why)}</div>
      <Fields prefix="and" disabled={!ed} fields={ANDROID_FIELDS} values={data.android} onChange={(key, v) => p.setPart('android', key, v)} errors={p.errs} />
      {photos('android')}
    </>;
    case 'custom': return <Custom {...p} photoBlock={photos('custom')} />;
    case 'confirm': return <>
      <Summary data={data} cust={p.cust} />
      <Fields prefix="conf" disabled={!ed} fields={CONFIRM_VISIT_FIELDS} values={data.info} onChange={(key, v) => p.setPart('info', key, v)} errors={p.errs} />
      <Fields prefix="conf" disabled={!ed} fields={CONFIRM_FIELDS} values={data.portal?.confirm} onChange={(key, v) => p.setPortal('confirm', key, v)} errors={p.errs} />
      <p className="alert info small">{t('v.notBinding')}</p>
    </>;
    case 'submit': return <Submit {...p} />;
  }
}

/** Step 2: the original restaurant questions, or the discovery template for the customer's business category. */
function Business(p: BodyProps) {
  const { tl } = useT();
  const kind = p.cust.business_category || '';
  const food = isFood(kind);
  const tpl = discoveryFor(kind);
  const profile = { ...(p.data.profile ?? {}), business_kind: kind || undefined };
  const disc = (p.data.portal?.discovery ?? {}) as Record<string, any>;
  const labels: Record<string, L> = food ? {} : { category: L2('Type of business (e.g. pharmacy, coaching centre)', 'ব্যবসার ধরন (যেমন ওষুধের দোকান, coaching centre)'), outlets: L2('Number of branches / locations', 'শাখা / জায়গার সংখ্যা'), daily_orders: L2('Approximate customers or orders per day', 'দিনে আনুমানিক গ্রাহক বা order'), order_method: L2('How customers buy or book today', 'এখন গ্রাহক কীভাবে কেনেন বা book করেন') };
  return <>
    <div className="alert info small"><Icon name="building" size="sm" /><span>{tl(L2('Questions for', 'যে ধরনের ব্যবসার প্রশ্ন'))}: <b>{tl(labelOf(BUSINESS_CATEGORIES, kind || 'restaurant'))}</b>{!kind && <> · {tl(L2('Set the business category in step 1 to see questions for other business types.', 'অন্য ধরনের ব্যবসার প্রশ্ন দেখতে ধাপ ১-এ ব্যবসার বিভাগ দিন।'))}</>}</span></div>
    <div className="guide5"><div className="say"><div className="k"><Icon name="chat" size="sm" />{tl(L2('Opening line', 'শুরুর কথা'))}</div>{tl(tpl.opening)}</div></div>
    <Fields prefix="biz" disabled={!p.editable} fields={BUSINESS_FIELDS} values={profile} labels={labels} onChange={(key, v) => p.setPart('profile', key, v)} errors={p.errs} />
    {tpl.groups.map((g, i) => <div key={i} className="qgroup"><b>{tl(g.title)}{food && <span className="xs faint"> · {tl(L2('optional', 'ঐচ্ছিক'))}</span>}</b>
      <Fields prefix={'disc-' + i} disabled={!p.editable} fields={g.fields} values={disc} onChange={(key, v) => p.setPortal('discovery', key, v)} errors={p.errs} /></div>)}
  </>;
}

function LocationButton({ onFound }: { onFound(url: string): void }) {
  const { t } = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'fail'>('idle');
  return <div className="row">
    <button type="button" disabled={state === 'busy' || !navigator.geolocation} onClick={() => {
      setState('busy');
      navigator.geolocation.getCurrentPosition(
        (pos) => { onFound(`https://maps.google.com/?q=${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}`); setState('idle'); },
        () => setState('fail'), { enableHighAccuracy: true, timeout: 15000 });
    }}>📍 {state === 'busy' ? t('v.locating') : t('v.location')}</button>
    {state === 'fail' && <span className="small tone-bad">{t('v.locationFail')}</span>}
  </div>;
}

const MODULE_EXTRA = MODULE_FIELDS.filter((f) => ['problem', 'behavior', 'acceptance'].includes(f.key));
function Modules(p: BodyProps) {
  const { t, tl } = useT();
  const mods = p.data.modules ?? {};
  const decided = Object.values(mods).filter((m: any) => m?.need).length;
  const set = (mk: string, k: string, v: any) => p.change((d) => ({ ...d, modules: { ...(d.modules ?? {}), [mk]: { ...((d.modules ?? {})[mk] ?? {}), [k]: v } } }));
  return <>
    {!isFood(p.cust.business_category) && <div className="alert info small"><Icon name="list" size="sm" /><span>{tl(L2('Zen OS modules are built for restaurants. Choose any that apply, or skip this step and write the customer’s needs in “Additional Requirements”.', 'Zen OS module restaurant-এর জন্য তৈরি। যেগুলো কাজে লাগে বেছে নিন, নয়তো এই ধাপ বাদ দিয়ে “অতিরিক্ত চাহিদা”-য় গ্রাহকের চাহিদা লিখুন।'))}</span></div>}
    <p className="muted">{decided} {t('v.modulesChosen')}</p>
    {MODULES.map(([mk, label]) => {
      const m: any = mods[mk] ?? {};
      const e = errorsFor(p.problems, mk);
      const active = m.need === 'required' || m.need === 'future';
      return <div key={mk} className={`module ${m.need ? 'chosen' : ''} ${Object.keys(e).length ? 'invalid' : ''}`}>
        <b>{tl(label)}</b>
        <div className="seg tri" role="radiogroup" aria-label={tl(label)}>
          {NEED.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={m.need === v} aria-pressed={m.need === v} disabled={!p.editable} onClick={() => set(mk, 'need', m.need === v ? '' : v)}>{tl(l)}</button>)}
        </div>
        {active && <Fields prefix={`mod-${mk}`} disabled={!p.editable} fields={MODULE_FIELDS.filter((f) => ['priority', 'explanation'].includes(f.key))} values={m} onChange={(k, v) => set(mk, k, v)} errors={e} labels={{ explanation: ['Customer notes', 'গ্রাহকের কথা'] }} />}
        {active && <details><summary>{t('v.moduleMore')}</summary><Fields prefix={`mod-${mk}`} disabled={!p.editable} fields={MODULE_EXTRA} values={m} onChange={(k, v) => set(mk, k, v)} errors={e} /></details>}
      </div>;
    })}
  </>;
}

function ListEditor({ items, fields, title, addLabel, onChange, problems, editable, labels, note }: {
  items: Record<string, unknown>[]; fields: Field[]; title: string; addLabel: string; onChange(items: Record<string, unknown>[]): void; problems: StepProblem[]; editable: boolean; labels?: Record<string, L>; note?: ReactNode;
}) {
  const { t } = useT();
  return <>
    {items.map((it, i) => <div key={i} className={`module chosen ${problems.some((x) => x.index === i) ? 'invalid' : ''}`}>
      <div className="row"><b>{title} {i + 1}</b>{editable && <button type="button" className="danger" onClick={() => onChange(items.filter((_, j) => j !== i))}>{t('v.remove')}</button>}</div>
      <Fields prefix={`${title}-${i}`} disabled={!editable} fields={fields} values={it} labels={labels} errors={errorsFor(problems, i)} onChange={(k, v) => onChange(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)))} />
      {note}
    </div>)}
    {editable && <button type="button" className="block" onClick={() => onChange([...items, {}])}>＋ {addLabel}</button>}
  </>;
}

function Printers(p: BodyProps & { photoBlock: ReactNode }) {
  const { t } = useT();
  const list = p.data.printers ?? [];
  const count = Number(p.data.printing?.printer_count ?? 0);
  return <>
    <Fields prefix="print" disabled={!p.editable} fields={PRINTING_FIELDS} values={p.data.printing} onChange={(k, v) => p.setPart('printing', k, v)} errors={p.errs} />
    {count > list.length && <p className="alert warn small">{count - list.length} × {t('v.addPrinter')}</p>}
    <ListEditor items={list} fields={PRINTER_FIELDS} title={t('v.printer')} addLabel={t('v.addPrinter')} problems={p.problems} editable={p.editable}
      onChange={(items) => p.change((d) => ({ ...d, printers: items }))} note={<p className="muted small">{t('v.pendingValidation')}</p>} />
    {p.photoBlock}
  </>;
}

const CUSTOM_ORDER = ['title', 'description', 'business_reason', 'priority', 'acceptance', 'customer_notes', 'feature_type', 'module_key', 'required_by'];
const CUSTOM_FIELDS_ORDERED = CUSTOM_ORDER.map((k) => CUSTOM_REQ_FIELDS.find((f) => f.key === k)!);
function Custom(p: BodyProps & { photoBlock: ReactNode }) {
  const { t } = useT();
  const list = p.data.custom ?? [];
  return <>
    <ListEditor items={list} fields={CUSTOM_FIELDS_ORDERED} title={t('v.requirement')} addLabel={t('v.addRequirement')} problems={p.problems} editable={p.editable}
      labels={{ acceptance: ['Expected result', 'প্রত্যাশিত ফলাফল'], feature_type: ['Is this a standard feature or something new?', 'এটি কি standard feature নাকি নতুন কিছু?'] }}
      onChange={(items) => p.change((d) => ({ ...d, custom: items }))} />
    {!list.length && <Fields prefix="cx" disabled={!p.editable} fields={CUSTOM_EXTRA} values={p.data.portal?.custom_extra} onChange={(k, v) => p.setPortal('custom_extra', k, v)} errors={p.errs} />}
    {p.photoBlock}
  </>;
}

/** A readable summary of everything collected, for the review with the customer. */
function Summary({ data, cust }: { data: PortalData; cust: Record<string, any> }) {
  const { t, tl } = useT();
  const show = (fields: readonly Field[], values: Record<string, any> | undefined) => fields.filter((f) => values?.[f.key] !== undefined && values?.[f.key] !== '' && values?.[f.key] !== null).map((f) => {
    const v = values![f.key];
    const text = f.type === 'tri' ? tl(labelOf([['yes', ['Yes', 'হ্যাঁ']], ['no', ['No', 'না']], ['not_sure', ['Not sure', 'নিশ্চিত নই']]], v)) : f.options ? tl(labelOf(f.options, v)) : String(v);
    return <div key={f.key}><dt>{tl(f.label)}</dt><dd>{text}</dd></div>;
  });
  const problems = PROBLEM_OPTIONS.filter((o) => data.portal?.problems?.[o.key] === 'yes').map((o) => tl(o.label));
  const mods = Object.entries(data.modules ?? {}).filter(([, m]: any) => m?.need);
  return <details className="summary" open>
    <summary>{t('v.summary')}</summary>
    <h3>{tl(GUIDES.intro.title)}</h3><dl className="facts">{show(INTRO_CUSTOMER_FIELDS, cust)}</dl>
    <h3>{tl(GUIDES.business.title)}</h3><dl className="facts">{show(BUSINESS_FIELDS, data.profile)}</dl>
    <h3>{tl(GUIDES.problems.title)}</h3><p>{problems.join(', ') || '—'}</p>{data.portal?.problems?.notes ? <p className="pre muted">{String(data.portal.problems.notes)}</p> : null}
    <h3>{tl(GUIDES.tech.title)}</h3><dl className="facts">{show(TECH_FIELDS, data.tech)}</dl>
    <h3>{tl(GUIDES.modules.title)}</h3><ul>{mods.map(([k, m]: any) => <li key={k}>{tl(labelOf(MODULES, k))}: <b>{tl(labelOf(NEED, m.need))}</b>{m.priority ? ` · ${m.priority}` : ''}{m.explanation ? ` — ${m.explanation}` : ''}</li>)}</ul>
    <h3>{tl(GUIDES.printers.title)}</h3><dl className="facts">{show(PRINTING_FIELDS, data.printing)}</dl>
    <ul>{(data.printers ?? []).map((x: any, i) => <li key={i}>{[x.purpose, x.brand, x.model, x.connection, x.paper && `${x.paper} mm`].filter(Boolean).join(' · ')}</li>)}</ul>
    <h3>{tl(GUIDES.android.title)}</h3><dl className="facts">{show(ANDROID_FIELDS, data.android)}</dl>
    <h3>{tl(GUIDES.custom.title)}</h3><ul>{(data.custom ?? []).map((x: any, i) => <li key={i}><b>{x.title}</b>{x.description ? ` — ${x.description}` : ''}</li>)}</ul>
  </details>;
}

function Submit(p: BodyProps) {
  const { t, tl } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const incomplete = DATA_STEPS.filter((k) => stepStatus(p.steps, k) !== 'completed');
  if (!p.editable) return <p className="muted">{p.visit.status === 'submitted' ? `${t('v.submitted')} · ${p.visit.reference ?? ''} · ${when(p.visit.submitted_at)}` : t('v.readOnly')}</p>;
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api(`/sp/visits/${p.visit.id}/submit`, { version: p.version });
      p.submitted({ reference: r.reference, followup: r.followup });
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409 && err.details?.reason === 'stale') p.onStale();
      setError(err);
    } finally { setBusy(false); }
  };
  return <>
    {incomplete.length ? <div className="alert warn"><b>{t('v.incomplete')}</b>
      <ul className="list">{incomplete.map((k) => <li key={k} className="item"><button type="button" className="pick" onClick={() => p.go(STEP_KEYS.indexOf(k))}><span>{STEP_KEYS.indexOf(k) + 1}. {tl(GUIDES[k].title)}</span><StepBadge status={stepStatus(p.steps, k)} /></button></li>)}</ul>
    </div> : <div className="alert good">{t('v.ready')}</div>}
    <ErrorBox error={error} />
    {error?.details?.incomplete && <ul>{error.details.incomplete.map((s: any) => <li key={s.step}>{tl(GUIDES[s.step as StepKey].title)}: {s.problems.map((x: StepProblem) => tl(x.label)).join(', ') || tl(['not completed', 'সম্পূর্ণ হয়নি'])}</li>)}</ul>}
    {error?.details?.missing && <ul>{error.details.missing.map((m: any, i: number) => <li key={i}>{tl(m.label)}</li>)}</ul>}
    <button type="button" className="primary big block" disabled={busy || incomplete.length > 0} onClick={submit}>{busy ? t('v.submitting') : t('v.submit')}</button>
  </>;
}

