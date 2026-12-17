/** Mobile field-visit form: one section at a time, saved as a server draft while typing. */
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, Badge, Card, ErrorBox, Fields, Loading, Page, api, useAction, useLoad, useMe, useT, when } from '../ui';
import { CUSTOM_REQ_FIELDS, MODULES, MODULE_FIELDS, NEED, PRINTER_FIELDS, VISIT_SECTIONS, visitProblems, type Missing, type VisitData } from '../../../shared/core';

export function Visit() {
  const { id } = useParams();
  const { data, error } = useLoad(`/visits/${id}`);
  if (!data) return <Loading error={error} />;
  return <VisitForm key={data.id} visit={data} />;
}

function VisitForm({ visit }: { visit: any }) {
  const t = useT();
  const { me } = useMe();
  const navigate = useNavigate();
  const editable = visit.status === 'draft' && visit.employee_id === me.id;
  const [data, setData] = useState<VisitData>(() => ({ printers: [], custom: [], modules: {}, ...visit.data }));
  const [step, setStep] = useState(0);
  const [saved, setSaved] = useState<string>(visit.updated_at);
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  const [checked, setChecked] = useState(false);
  const [dirty, setDirty] = useState(false);
  const latest = useRef(data);
  latest.current = data;
  const submit = useAction();

  const save = async () => {
    const snapshot = latest.current;
    try {
      await api(`/visits/${visit.id}`, { data: snapshot }, 'PUT');
      if (latest.current === snapshot) setDirty(false);
      setSaved(new Date().toISOString()); setSaveError(null);
    } catch (e) { setSaveError(e as ApiError); }
  };
  useEffect(() => {
    if (!dirty || !editable) return;
    const timer = setTimeout(save, 1200);
    return () => clearTimeout(timer);
  }, [data, dirty]); // eslint-disable-line
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Leaving the screen inside the app must not drop the last second of typing.
  const pending = useRef(false);
  pending.current = dirty && editable;
  useEffect(() => () => { if (pending.current) api(`/visits/${visit.id}`, { data: latest.current }, 'PUT').catch(() => {}); }, []); // eslint-disable-line

  const change = (fn: (d: VisitData) => VisitData) => { if (!editable) return; setData(fn); setDirty(true); };
  const problems = visitProblems(data);
  const shown = checked ? problems : [];
  const errorsFor = (section: string, index?: number | string) => Object.fromEntries(shown.filter((p) => p.section === section && p.index === index).map((p) => [p.field, p.problem]));

  const steps = [...VISIT_SECTIONS.map((s) => [s.key, t(s.title)]), ['modules', t('Modules needed', 'কোন কোন module')], ['custom', t('Other requirements', 'অন্য চাহিদা')], ['review', t('Check and submit', 'দেখে জমা দিন')]];
  const [key] = steps[step];
  const section = VISIT_SECTIONS.find((s) => s.key === key);
  const setList = (name: 'printers' | 'custom', i: number, k: string, v: unknown) => change((d) => ({ ...d, [name]: d[name]!.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }));
  const removeFrom = (name: 'printers' | 'custom', i: number) => change((d) => ({ ...d, [name]: d[name]!.filter((_, j) => j !== i) }));
  const where = (p: Missing) => steps.findIndex((s) => s[0] === p.section);

  return (
    <Page title={t('Field visit', 'Field visit')} sub={<><Link to={`/customers/${visit.customer.id}`}>{visit.customer.restaurant_name}</Link> · {visit.employee_name} · {visit.status === 'submitted' ? <Badge value={t('Submitted', 'জমা হয়েছে')} tone="good" /> : <Badge value={t('Draft', 'খসড়া')} tone="warn" />}</>}>
      <div className="stepper">{steps.map(([k, label], i) => <button type="button" key={k} data-testid={`step-${k}`} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>{i + 1}. {label}{checked && problems.some((p) => p.section === k) ? ' ⚠' : ''}</button>)}</div>
      <Card title={steps[step][1]}>
        <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {section && <>
            {section.hint && <div className="alert info">{t(section.hint)}</div>}
            <Fields idPrefix={section.key} fields={section.fields} values={(data as any)[section.key] ?? {}} errors={errorsFor(section.key)} onChange={(k, v) => change((d) => ({ ...d, [section.key]: { ...(d as any)[section.key], [k]: v } }))} />
          </>}
          {key === 'printing' && <>
            <h3>{t('Each printer', 'প্রতিটি printer')}</h3>
            {(data.printers ?? []).map((p, i) => <div className="module chosen" key={i}>
              <div className="row"><b>{t('Printer', 'Printer')} {i + 1}</b> <Badge value={t('Pending Technical Validation', 'Technical যাচাই বাকি')} tone="warn" /></div>
              <Fields idPrefix={`printer${i}`} fields={PRINTER_FIELDS} values={p} errors={errorsFor('printing', i)} onChange={(k, v) => setList('printers', i, k, v)} />
              <button type="button" className="danger" onClick={() => removeFrom('printers', i)}>{t('Remove', 'সরান')}</button>
            </div>)}
            {shown.some((p) => p.field === 'printers') && <div className="alert bad">{t(shown.find((p) => p.field === 'printers')!.label)}</div>}
            <button type="button" data-testid="add-printer" onClick={() => change((d) => ({ ...d, printers: [...(d.printers ?? []), {}] }))}>+ {t('Add printer', 'Printer যোগ করুন')}</button>
          </>}
          {key === 'modules' && <>
            {shown.some((p) => p.field === 'modules') && <div className="alert bad">{t(shown.find((p) => p.field === 'modules')!.label)}</div>}
            {MODULES.map(([mk, label]) => {
              const m: any = data.modules?.[mk] ?? {};
              const set = (k: string, v: unknown) => change((d) => ({ ...d, modules: { ...d.modules, [mk]: { ...d.modules?.[mk], [k]: v } } }));
              return <div className={`module ${m.need === 'required' || m.need === 'future' ? 'chosen' : ''}`} key={mk}>
                <div className="row"><b>{t(label)}</b>
                  <div className="seg" role="group" aria-label={t(label)}>{NEED.map(([v, l]) => <button type="button" key={v} data-testid={`need-${mk}-${v}`} aria-pressed={m.need === v} onClick={() => set('need', m.need === v ? '' : v)}>{v === 'future' ? t('Future', 'পরে') : t(l)}</button>)}</div>
                </div>
                {(m.need === 'required' || m.need === 'future') && <Fields idPrefix={mk} fields={MODULE_FIELDS.filter((f) => f.key !== 'need')} values={m} errors={errorsFor('modules', mk)} onChange={set} />}
              </div>;
            })}
          </>}
          {key === 'custom' && <>
            <p className="muted">{t('Add anything the standard modules do not cover. There is no limit.', 'সাধারণ module-এ যা নেই তা যোগ করুন। কোনো সীমা নেই।')}</p>
            {(data.custom ?? []).map((c, i) => <div className="module chosen" key={i}>
              <Fields idPrefix={`custom${i}`} fields={CUSTOM_REQ_FIELDS} values={c} errors={errorsFor('custom', i)} onChange={(k, v) => setList('custom', i, k, v)} />
              <button type="button" className="danger" onClick={() => removeFrom('custom', i)}>{t('Remove', 'সরান')}</button>
            </div>)}
            <button type="button" data-testid="add-custom" onClick={() => change((d) => ({ ...d, custom: [...(d.custom ?? []), { priority: 'medium', feature_type: 'custom' }] }))}>+ {t('Add requirement', 'চাহিদা যোগ করুন')}</button>
          </>}
        </fieldset>
        {key === 'review' && <>
          {problems.length === 0 ? <div className="alert good">{t('All mandatory fields are filled.', 'সব দরকারি ঘর পূরণ হয়েছে।')}</div> : <>
            <div className="alert warn">{t(`${problems.length} item(s) still needed:`, `এখনো ${problems.length}টি বিষয় বাকি:`)}</div>
            <ul data-testid="missing-list">{problems.map((p, i) => <li key={i}><button type="button" onClick={() => { setChecked(true); setStep(where(p)); }}>{steps[where(p)][1]} › {typeof p.index === 'string' ? t(MODULES.find((m) => m[0] === p.index)![1]) + ' › ' : typeof p.index === 'number' ? `#${p.index + 1} › ` : ''}{t(p.label)}</button></li>)}</ul>
          </>}
          <p>{t('Attach photos or documents from the customer page, under “Files & history”.', 'ছবি বা document গ্রাহকের page-এ “File ও ইতিহাস” থেকে যোগ করুন।')}</p>
        </>}
        <ErrorBox error={submit.error} />
      </Card>
      <div className="stickybar">
        <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>← {t('Back', 'আগে')}</button>
        {step < steps.length - 1 && <button type="button" className="primary" data-testid="next-step" onClick={() => setStep(step + 1)}>{t('Next', 'পরে')} →</button>}
        {editable && key === 'review' && <button type="button" className="primary" data-testid="submit-visit" disabled={submit.busy} onClick={() => { setChecked(true); if (!problems.length) submit.run(async () => { pending.current = false; setDirty(false); await api(`/visits/${visit.id}/submit`, { data: latest.current }); navigate(`/customers/${visit.customer.id}`); }); }}>{t('Submit visit', 'Visit জমা দিন')}</button>}
        {editable && <button type="button" onClick={save}>{t('Save draft', 'খসড়া save')}</button>}
        {editable && <span className="muted" data-testid="save-state">{saveError ? '⚠ ' + t(saveError.text.en, saveError.text.bn) : dirty ? t('Not saved yet…', 'এখনো save হয়নি…') : `✓ ${t('Saved', 'Save হয়েছে')} ${when(saved)}`}</span>}
      </div>
    </Page>
  );
}
