/** Small, touch-friendly building blocks for the portal. */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { isVisible, labelOf, type Field, type L, type Opt } from '../../shared/core';
import { STEP_STATUS, type StepStatus } from '../../shared/salesportal';
import { api, ApiError, shrinkPhoto } from './api';
import { usePrefs, useT, type Key, type Lang } from './i18n';

export interface Me { id: number; email: string; name: string; role: string; language: Lang; must_change_password: boolean; permissions: string[] }
export const MeContext = createContext<Me>(null!);
export const useMe = () => useContext(MeContext);

export function LangSwitch() {
  const { lang, setLang } = usePrefs();
  const signedIn = useContext(MeContext);
  const choose = (l: Lang) => {
    setLang(l);
    if (signedIn) api('/me/language', { language: l }, 'PUT').catch(() => { /* kept locally; saved next time */ });
  };
  return (
    <div className="seg lang" role="group" aria-label="Language / ভাষা">
      <button type="button" aria-pressed={lang === 'bn'} onClick={() => choose('bn')} lang="bn">বাংলা</button>
      <button type="button" aria-pressed={lang === 'en'} onClick={() => choose('en')}>English</button>
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error?: ApiError | null; onRetry?(): void }) {
  const { t, lang } = useT();
  if (!error) return null;
  return <div className="alert bad" role="alert">{lang === 'bn' ? error.text.bn : error.text.en}{onRetry && <button type="button" className="link" onClick={onRetry}>{t('common.retry')}</button>}</div>;
}
export function Loading({ error, onRetry }: { error?: ApiError; onRetry?(): void }) {
  const { t } = useT();
  return error ? <ErrorBox error={error} onRetry={onRetry} /> : <p className="muted center" aria-busy>{t('common.loading')}</p>;
}

/** Runs an action once at a time and keeps its error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const lock = useRef(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (lock.current) return undefined;
    lock.current = true; setBusy(true); setError(null);
    try { return await fn(); }
    catch (e) { setError(e instanceof ApiError ? e : new ApiError(0, 'error', { en: String(e), bn: String(e) })); return undefined; }
    finally { lock.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}

export function Progress({ percent, label }: { percent: number; label?: string }) {
  return <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label}><i style={{ width: `${percent}%` }} /></div>;
}
const STATUS_TONE: Record<StepStatus, string> = { not_started: '', in_progress: 'warn', completed: 'good', needs_attention: 'bad' };
export function StepBadge({ status }: { status: StepStatus }) {
  const { tl } = useT();
  return <span className={`badge ${STATUS_TONE[status]}`}>{tl(labelOf(STEP_STATUS, status))}</span>;
}
export function Badge({ value, options, tone }: { value: string | null | undefined; options?: readonly Opt[]; tone?: string }) {
  const { tl } = useT();
  if (!value) return null;
  return <span className={`badge ${tone ?? ''}`}>{options ? tl(labelOf(options, value)) : value}</span>;
}
export const day = (v?: string | null) => (v ? new Date(v.length === 10 ? v + 'T00:00:00' : v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const when = (v?: string | null) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export function Section({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return <section className="card">{(title || actions) && <div className="cardhead">{title && <h2>{title}</h2>}{actions}</div>}{children}</section>;
}

/* ---------- form fields from shared specs ---------- */
export type Errors = Record<string, string | undefined>;
const isYesOnly = (f: Field) => f.type === 'select' && f.options?.length === 1 && f.options[0][0] === 'yes';
export function FieldInput({ f, value, onChange, error, id, label }: { f: Field; value: any; onChange(v: any): void; error?: string; id: string; label?: L }) {
  const { t, tl } = useT();
  const text = tl(label ?? f.label);
  const msg = error && t(error === 'required' ? 'common.required' : error === 'too_long' ? 'common.tooLong' : 'common.invalid');
  if (isYesOnly(f))
    return (
      <label className={`check ${error ? 'invalid' : ''}`} htmlFor={id}>
        <input id={id} type="checkbox" checked={value === 'yes'} onChange={(e) => onChange(e.target.checked ? 'yes' : '')} />
        <span>{text}{f.required && <b className="req"> *</b>}</span>
        {msg && <small className="err">{msg}</small>}
      </label>
    );
  let control: ReactNode;
  const common = { id, name: f.key, 'aria-invalid': !!error, value: value ?? '', onChange: (e: any) => onChange(e.target.value) };
  if (f.type === 'textarea') control = <textarea {...common} rows={3} />;
  else if (f.type === 'select') control = <select {...common}><option value="">{t('common.choose')}</option>{f.options?.map((o) => <option key={o[0]} value={o[0]}>{tl(o[1])}</option>)}</select>;
  else if (f.type === 'tri') control = (
    <div className="seg tri" role="radiogroup" aria-labelledby={id + '-l'} id={id}>
      {(['yes', 'no', 'not_sure'] as const).map((v) => <button type="button" role="radio" key={v} aria-checked={value === v} aria-pressed={value === v} onClick={() => onChange(value === v ? '' : v)}>{t(v === 'yes' ? 'common.yes' : v === 'no' ? 'common.no' : 'common.notSure')}</button>)}
    </div>
  );
  else control = <input {...common} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'datetime' ? 'datetime-local' : f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : f.type === 'url' ? 'url' : 'text'}
    inputMode={f.type === 'number' || f.type === 'pin' ? 'numeric' : f.type === 'phone' ? 'tel' : undefined} min={f.type === 'number' ? 0 : undefined} autoComplete="off" />;
  return (
    <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor={id} id={id + '-l'}>{text}{f.required && <b className="req" aria-hidden> *</b>}</label>
      {control}
      {msg && <small className="err">{msg}</small>}
    </div>
  );
}
export function Fields({ fields, values, onChange, errors, prefix, labels, disabled }: {
  fields: readonly Field[]; values: Record<string, any> | undefined; onChange(k: string, v: any): void; errors?: Errors; prefix: string; labels?: Record<string, L>; disabled?: boolean;
}) {
  const v = values ?? {};
  return <fieldset className="fields" disabled={disabled}>{fields.filter((f) => isVisible(f, v)).map((f) => <FieldInput key={f.key} f={f} id={`${prefix}-${f.key}`} value={v[f.key]} onChange={(x) => onChange(f.key, x)} error={errors?.[f.key]} label={labels?.[f.key]} />)}</fieldset>;
}

/* ---------- photos for a visit step ---------- */
export function Photos({ customerId, visitId, label, photos, onAdded, disabled }: { customerId: number; visitId: number; label: string; photos: any[]; onAdded(): void; disabled?: boolean }) {
  const { t } = useT();
  const { busy, error, run } = useAction();
  const mine = photos.filter((p) => p.label === label);
  const add = (file: File | undefined) => file && run(async () => {
    const form = new FormData();
    form.set('entity_type', 'visit'); form.set('entity_id', String(visitId)); form.set('label', label);
    form.set('file', await shrinkPhoto(file));
    await api(`/customers/${customerId}/attachments`, form);
    onAdded();
  });
  return (
    <div className="photos">
      <b>{t('v.photos')}</b>
      <div className="thumbs">
        {mine.map((p) => p.mime?.startsWith('image/')
          ? <a key={p.id} href={`/api/attachments/${p.id}?inline=1`} target="_blank" rel="noreferrer"><img src={`/api/attachments/${p.id}?inline=1`} alt={p.filename} loading="lazy" /></a>
          : <a key={p.id} className="file" href={`/api/attachments/${p.id}`}>{p.filename}</a>)}
      </div>
      {!disabled && <label className="button photo-btn">
        <input type="file" accept="image/*,.pdf" capture="environment" onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} disabled={busy} />
        📷 {busy ? t('v.uploading') : t('v.addPhoto')}
      </label>}
      <p className="muted small">{t('v.photoHint')}</p>
      <ErrorBox error={error} />
    </div>
  );
}

export function Stat({ value, label, tone, onClick }: { value: number | undefined; label: Key; tone?: string; onClick?(): void }) {
  const { t } = useT();
  const body = <><b>{value ?? '–'}</b><span>{t(label)}</span></>;
  return onClick ? <button type="button" className={`stat ${tone ?? ''}`} onClick={onClick}>{body}</button> : <div className={`stat ${tone ?? ''}`}>{body}</div>;
}
