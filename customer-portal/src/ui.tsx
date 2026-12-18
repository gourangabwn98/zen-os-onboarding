/** Building blocks for the Customer Portal. */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { isVisible, type Field, type L } from '../../shared/core';
import { api, ApiError, shrinkPhoto } from './api';
import { usePrefs, useT, type Key, type Lang } from './i18n';

export interface Account { id: number; email: string; name: string; phone: string | null; role: 'owner' | 'member'; language: Lang; customer: { id: number; business_name: string; restaurant_name: string } }
export const AccountContext = createContext<Account>(null!);
export const useAccount = () => useContext(AccountContext);

export function LangSwitch({ dark }: { dark?: boolean }) {
  const { lang, setLang } = usePrefs();
  const signedIn = useContext(AccountContext);
  const choose = (l: Lang) => { setLang(l); if (signedIn) api('/c/me/language', { language: l }, 'PUT').catch(() => {}); };
  return <div className="seg" role="group" aria-label="Language / ভাষা" style={dark ? { background: 'transparent' } : undefined}>
    <button type="button" aria-pressed={lang === 'bn'} onClick={() => choose('bn')} lang="bn">বাংলা</button>
    <button type="button" aria-pressed={lang === 'en'} onClick={() => choose('en')}>EN</button>
  </div>;
}
export function ErrorBox({ error, onRetry }: { error?: ApiError | null; onRetry?(): void }) {
  const { t, lang } = useT();
  if (!error) return null;
  return <div className="alert bad" role="alert"><span>⚠️ {lang === 'bn' ? error.text.bn : error.text.en}</span>{onRetry && <button type="button" className="link" onClick={onRetry}>{t('common.retry')}</button>}</div>;
}
export function Loading({ error, onRetry }: { error?: ApiError; onRetry?(): void }) {
  const { t } = useT();
  return error ? <ErrorBox error={error} onRetry={onRetry} /> : <div aria-busy="true" aria-label={t('common.loading')}><div className="skeleton" /><div className="skeleton" /><div className="skeleton short" /></div>;
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const lock = useRef(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (lock.current) return undefined;
    lock.current = true; setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError(e instanceof ApiError ? e : new ApiError(0, 'error', { en: String(e), bn: String(e) })); return undefined; }
    finally { lock.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}
export const Card = ({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) =>
  <section className={`card fade ${className ?? ''}`}>{(title || actions) && <div className="cardhead">{title && <h2>{title}</h2>}{actions}</div>}{children}</section>;
export const Progress = ({ percent }: { percent: number }) => <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${percent}%` }} /></div>;
export function Ring({ percent }: { percent: number }) {
  const r = 46, c = 2 * Math.PI * r;
  return <svg className="ring" viewBox="0 0 112 112" role="img" aria-label={`${percent}%`}><circle className="bg" cx="56" cy="56" r={r} /><circle className="fg" cx="56" cy="56" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} transform="rotate(-90 56 56)" /><text x="56" y="63" textAnchor="middle">{percent}%</text></svg>;
}
export const Empty = ({ icon, text }: { icon: string; text: string }) => <div className="empty"><span className="ic" aria-hidden>{icon}</span>{text}</div>;
export const day = (v?: string | null) => (v ? new Date(v.length === 10 ? v + 'T00:00:00' : v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const when = (v?: string | null) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const inr = (n: number | null | undefined) => (n === null || n === undefined ? '—' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));

export type Errors = Record<string, string | undefined>;
export function FieldInput({ f, value, onChange, error, id }: { f: Field; value: any; onChange(v: any): void; error?: string; id: string }) {
  const { t, tl } = useT();
  const msg = error && t(error === 'required' ? 'common.required' : error === 'too_long' ? 'common.tooLong' : 'common.invalid');
  const common = { id, name: f.key, 'aria-invalid': !!error, value: value ?? '', onChange: (e: any) => onChange(e.target.value) };
  let control: ReactNode;
  if (f.type === 'textarea') control = <textarea {...common} rows={3} />;
  else if (f.type === 'select') control = <select {...common}><option value="">{t('common.choose')}</option>{f.options?.map((o) => <option key={o[0]} value={o[0]}>{tl(o[1])}</option>)}</select>;
  else if (f.type === 'tri') control = <div className="seg full" role="radiogroup" aria-labelledby={id + '-l'} id={id}>{(['yes', 'no', 'not_sure'] as const).map((v) => <button type="button" role="radio" key={v} aria-checked={value === v} aria-pressed={value === v} onClick={() => onChange(value === v ? '' : v)}>{t(v === 'yes' ? 'common.yes' : v === 'no' ? 'common.no' : 'common.notSure')}</button>)}</div>;
  else control = <input {...common} type={f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : f.type === 'url' ? 'url' : f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} inputMode={f.type === 'phone' ? 'tel' : f.type === 'number' ? 'numeric' : undefined} />;
  return <div className={`field ${f.type === 'textarea' ? 'wide' : ''}`}><label htmlFor={id} id={id + '-l'}>{tl(f.label)}{f.required && <b className="req" aria-hidden> *</b>}</label>{control}{msg && <small className="err">{msg}</small>}</div>;
}
export function Fields({ fields, values, onChange, errors, prefix, disabled }: { fields: readonly Field[]; values: Record<string, any> | undefined; onChange(k: string, v: any): void; errors?: Errors; prefix: string; disabled?: boolean }) {
  const v = values ?? {};
  return <fieldset className="fields" disabled={disabled}>{fields.filter((f) => isVisible(f, v)).map((f) => <FieldInput key={f.key} f={f} id={`${prefix}-${f.key}`} value={v[f.key]} onChange={(x) => onChange(f.key, x)} error={errors?.[f.key]} />)}</fieldset>;
}
export function Uploader({ category, onDone, label, path = '/c/uploads' }: { category: string; onDone(): void; label?: L; path?: string }) {
  const { t, tl } = useT();
  const { busy, error, run } = useAction();
  const send = (file?: File) => file && run(async () => {
    const form = new FormData();
    form.set('category', category);
    form.set('file', await shrinkPhoto(file));
    await api(path, form);
    onDone();
  });
  return <div>
    <label className="upload"><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt,.csv,image/*" onChange={(e) => { send(e.target.files?.[0]); e.target.value = ''; }} disabled={busy} />
      <div style={{ fontSize: '1.6rem' }} aria-hidden>⬆️</div><b>{label ? tl(label) : t('doc.upload')}</b><div className="muted small">{busy ? '…' : t('doc.drop')}</div></label>
    <ErrorBox error={error} />
  </div>;
}
export const Stat = ({ icon, value, label, onClick }: { icon: string; value: ReactNode; label: Key; onClick?(): void }) => {
  const { t } = useT();
  const body = <><span className="ic" aria-hidden>{icon}</span><b>{value}</b><span>{t(label)}</span></>;
  return onClick ? <button type="button" className="stat" onClick={onClick}>{body}</button> : <div className="stat">{body}</div>;
};
