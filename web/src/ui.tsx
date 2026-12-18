/** Language, theme, API access and the small set of components every screen is built from. */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { isVisible, labelOf, type Field, type L, type Opt } from '../../shared/core';
import { clearLoadCache, dedupe, useCachedLoad, type LoadOptions } from '../../shared/swr';

/* ---------- preferences (per browser, only a convenience) ---------- */
export type Lang = 'en' | 'bn';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

interface Prefs { lang: Lang; setLang(l: Lang): void; theme: 'light' | 'dark'; toggleTheme(): void }
const PrefsContext = createContext<Prefs>(null!);
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(read('ezx-lang') === 'bn' ? 'bn' : 'en');
  const [theme, setTheme] = useState<'light' | 'dark'>((read('ezx-theme') as 'light' | 'dark') || (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  useEffect(() => { document.documentElement.lang = lang; write('ezx-lang', lang); }, [lang]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return <PrefsContext.Provider value={{ lang, setLang: setLangState, theme, toggleTheme: () => setTheme((t) => { const n = t === 'dark' ? 'light' : 'dark'; write('ezx-theme', n); return n; }) }}>{children}</PrefsContext.Provider>;
}
export const usePrefs = () => useContext(PrefsContext);
/** t('English', 'বাংলা') or t(['English','বাংলা']) */
export function useT() {
  const { lang } = usePrefs();
  return useCallback((a: string | L, b?: string): string => (typeof a === 'string' ? (lang === 'bn' && b ? b : a) : a[lang === 'bn' ? 1 : 0]), [lang]);
}

export function LangToggle() {
  const { lang, setLang, theme, toggleTheme } = usePrefs();
  return (
    <div className="toggles">
      <div className="seg lang" role="group" aria-label="Language / ভাষা">
        <button type="button" data-testid="lang-en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
        <button type="button" data-testid="lang-bn" aria-pressed={lang === 'bn'} onClick={() => setLang('bn')} lang="bn">বাংলা</button>
      </div>
      <button type="button" className="icon" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Light theme' : 'Dark theme'} title={theme === 'dark' ? 'Light theme' : 'Dark theme'}>{theme === 'dark' ? '☀' : '☾'}</button>
    </div>
  );
}

/* ---------- API ---------- */
export class ApiError extends Error {
  constructor(public status: number, public code: string, public text: { en: string; bn: string }, public details?: any) { super(text.en); }
}
export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  // Identical GET requests made at the same moment share one network request.
  if (body === undefined && (!method || method === 'GET')) return dedupe(path, () => send<T>(path));
  return send<T>(path, body, method);
}
async function send<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const isForm = body instanceof FormData;
  let r: Response;
  try {
    r = await fetch('/api' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'), credentials: 'same-origin',
      headers: { 'x-requested-with': 'ezentix', ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline', { en: 'No connection to the server. Your last action was not saved.', bn: 'Server-এর সঙ্গে সংযোগ নেই। শেষ কাজটি save হয়নি।' });
  }
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && path !== '/auth/login' && path !== '/auth/me') { clearLoadCache(); window.dispatchEvent(new Event('ezx-signed-out')); }
    throw new ApiError(r.status, json?.error ?? 'error', json?.message ?? { en: `Request failed (${r.status})`, bn: `অনুরোধ ব্যর্থ (${r.status})` }, json?.details);
  }
  // A new sign-in or a sign-out starts with an empty cache, so nobody sees the previous user's data.
  if (/\/auth\/(login|logout)$/.test(path)) clearLoadCache();
  return json as T;
}
/** Loads data. { cache: true } (read-only screens only) shows the last data instantly on a revisit and refreshes it in the background. */
export function useLoad<T = any>(path: string | null, opts: LoadOptions = {}) {
  return useCachedLoad<T, ApiError>(path, (p) => api<T>(p), opts);
}
export function ErrorBox({ error }: { error?: ApiError | null }) {
  const t = useT();
  if (!error) return null;
  return <div className="alert bad" role="alert">{t(error.text.en, error.text.bn)}</div>;
}
export function Loading({ error }: { error?: ApiError }) {
  const t = useT();
  return error ? <ErrorBox error={error} /> : <div aria-busy="true" aria-label={t('Loading…', 'আসছে…')}><div className="skeleton" /><div className="skeleton" /><div className="skeleton short" /></div>;
}
/** Runs an action, shows its error, and prevents a double click from doing it twice. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const lock = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError(null);
    try { await fn(); return true; }
    catch (e) { setError(e instanceof ApiError ? e : new ApiError(0, 'error', { en: String(e), bn: String(e) })); return false; }
    finally { lock.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}
export function Btn({ onClick, children, kind, disabled }: { onClick(): Promise<unknown> | unknown; children: ReactNode; kind?: 'primary' | 'danger'; disabled?: boolean }) {
  const { busy, error, run } = useAction();
  return <span className="btnwrap"><button type="button" className={kind} disabled={busy || disabled} onClick={() => run(async () => onClick())}>{children}</button><ErrorBox error={error} /></span>;
}

/* ---------- layout pieces ---------- */
export function Page({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <><div className="pagehead"><div><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>{actions && <div className="actions">{actions}</div>}</div>{children}</>;
}
export function Card({ title, children, actions }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <section className="card">{(title || actions) && <div className="cardhead">{title && <h2>{title}</h2>}{actions}</div>}{children}</section>;
}
const TONE: Record<string, string> = {};
for (const [tone, keys] of Object.entries({
  good: 'approved accepted paid won pass verified delivered done compatible resolved issued yes',
  warn: 'pending_approval internal_review feasibility_review customer_review negotiation partial on_hold waiting_customer revision pending pending_test pending_device_info pending_validation fixed blocked medium pending_customer_approval estimated scope_review feasibility proposal_pending not_sure alternative_required',
  bad: 'rejected lost fail overdue cancelled open escalated critical high not_compatible unpaid no',
})) for (const k of keys.split(' ')) TONE[k] = tone;
export function Badge({ value, options, tone }: { value: string | null | undefined; options?: readonly Opt[]; tone?: string }) {
  const t = useT();
  if (!value) return <span className="muted">—</span>;
  return <span className={`badge ${tone ?? TONE[value] ?? ''}`}>{options ? t(labelOf(options, value)) : value}</span>;
}
export interface Column<R> { head: ReactNode; cell(row: R): ReactNode; num?: boolean }
export function Table<R>({ columns, rows, empty, to }: { columns: Column<R>[]; rows: R[]; empty?: ReactNode; to?: (r: R) => string }) {
  const t = useT();
  if (!rows.length) return <p className="empty">{empty ?? t('Nothing here yet.', 'এখনো কিছু নেই।')}</p>;
  return (
    <div className="tablewrap"><table>
      <thead><tr>{columns.map((c, i) => <th key={i} className={c.num ? 'num' : ''}>{c.head}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={(r as any).id ?? i}>{columns.map((c, j) => (
        <td key={j} className={c.num ? 'num' : ''} data-label={typeof c.head === 'string' ? c.head : ''}>{j === 0 && to ? <Link to={to(r)}>{c.cell(r)}</Link> : c.cell(r)}</td>
      ))}</tr>)}</tbody>
    </table></div>
  );
}
export function Tabs({ tabs, active, onChange }: { tabs: [string, string][]; active: string; onChange(k: string): void }) {
  return <div className="tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" type="button" data-testid={`tab-${k}`} aria-selected={active === k} onClick={() => onChange(k)}>{label}</button>)}</div>;
}
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return <dl className="facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v === null || v === undefined || v === '' ? '—' : v}</dd></div>)}</dl>;
}
export const day = (v?: string | null) => (v ? new Date(v.length === 10 ? v + 'T00:00:00' : v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const when = (v?: string | null) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));

/* ---------- forms ---------- */
export interface UiField extends Omit<Field, 'type'> { type: Field['type'] | 'check' | 'file' }
export const field = (key: string, en: string, bn: string, type: UiField['type'] = 'text', extra: Partial<UiField> = {}): UiField => ({ key, label: [en, bn], type, ...extra });

export function FieldInput({ f, value, onChange, error, idPrefix = 'f' }: { f: UiField; value: any; onChange(v: any): void; error?: string; idPrefix?: string }) {
  const t = useT();
  const id = `${idPrefix}-${f.key}`;
  const common = { id, name: f.key, 'aria-invalid': !!error, value: value ?? '', onChange: (e: any) => onChange(e.target.value) };
  const message = error && (error === 'required' ? t('This is needed.', 'এটি দিতে হবে।') : error === 'too_long' ? t('Too long.', 'অনেক বড়।') : t('Not valid.', 'সঠিক নয়।'));
  let control: ReactNode;
  if (f.type === 'textarea') control = <textarea {...common} rows={3} />;
  else if (f.type === 'select') control = <select {...common}><option value="">{t('Choose…', 'বেছে নিন…')}</option>{f.options?.map((o) => <option key={o[0]} value={o[0]}>{t(o[1])}</option>)}</select>;
  else if (f.type === 'tri') control = <div className="seg" role="group" aria-labelledby={id + '-l'} id={id}>{([['yes', t('Yes', 'হ্যাঁ')], ['no', t('No', 'না')], ['not_sure', t('Not sure', 'নিশ্চিত নই')]] as const).map(([v, l]) => <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(value === v ? '' : v)}>{l}</button>)}</div>;
  else if (f.type === 'check') control = <input id={id} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
  else if (f.type === 'file') control = <input id={id} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt,.csv" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />;
  else control = <input {...common} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'datetime' ? 'datetime-local' : f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : f.type === 'url' ? 'url' : 'text'} inputMode={f.type === 'pin' ? 'numeric' : undefined} min={f.type === 'number' ? 0 : undefined} step={f.type === 'number' ? 'any' : undefined} />;
  return (
    <div className={`field ${f.type === 'textarea' || f.type === 'file' ? 'wide' : ''} ${f.type === 'check' ? 'check' : ''}`}>
      <label htmlFor={id} id={id + '-l'}>{t(f.label)}{f.required && <span className="req" aria-hidden> *</span>}</label>
      {control}
      {message && <small className="err">{message}</small>}
    </div>
  );
}
export function Fields({ fields, values, onChange, errors, idPrefix }: { fields: readonly UiField[]; values: Record<string, any>; onChange(k: string, v: any): void; errors?: Record<string, string>; idPrefix?: string }) {
  return <div className="grid">{fields.filter((f) => isVisible(f as Field, values)).map((f) => <FieldInput key={f.key} f={f} value={values[f.key]} onChange={(v) => onChange(f.key, v)} error={errors?.[f.key]} idPrefix={idPrefix} />)}</div>;
}

/** A button that opens a small form. File fields are uploaded first and sent as attachment_id. */
export function ActionForm({ label, fields, submit, initial, kind, upload, open: startOpen, name, note }: {
  label: string; fields: UiField[]; submit(values: Record<string, any>): Promise<unknown>; initial?: Record<string, any>; kind?: 'primary' | 'danger';
  upload?: { customerId: number; entity: string; entityId?: number }; open?: boolean; name?: string; note?: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(!!startOpen);
  const [values, setValues] = useState<Record<string, any>>(initial ?? {});
  const { busy, error, run } = useAction();
  if (!open) return <button type="button" className={kind} data-testid={name && `open-${name}`} onClick={() => { setValues(initial ?? {}); setOpen(true); }}>{label}</button>;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const out: Record<string, any> = { ...values };
      for (const f of fields.filter((x) => x.type === 'file')) {
        const file = out[f.key];
        delete out[f.key];
        if (file && upload) {
          const form = new FormData();
          form.set('entity_type', upload.entity);
          form.set('entity_id', String(upload.entityId ?? upload.customerId));
          form.set('file', file);
          out.attachment_id = (await api(`/customers/${upload.customerId}/attachments`, form)).id;
        }
      }
      await submit(out);
      setOpen(!!startOpen); setValues(initial ?? {});
    });
  };
  return (
    <form className="actionform" onSubmit={onSubmit} data-testid={name && `form-${name}`} noValidate>
      <b>{label}</b>{note && <p className="muted">{note}</p>}
      <Fields fields={fields} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} errors={error?.details} idPrefix={name ?? label} />
      <ErrorBox error={error} />
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>{t('Save', 'Save করুন')}</button>
        {!startOpen && <button type="button" onClick={() => setOpen(false)}>{t('Cancel', 'বাতিল')}</button>}
      </div>
    </form>
  );
}

/* ---------- people ---------- */
export interface Person { id: number; name: string; role: string }
export interface Me { id: number; email: string; name: string; role: string; must_change_password: boolean; permissions: string[] }
export const AuthContext = createContext<{ me: Me; people: Person[] }>(null!);
export const useMe = () => {
  const { me, people } = useContext(AuthContext);
  return { me, people, can: (...p: string[]) => p.some((x) => me.permissions.includes(x)), options: (...roles: string[]): Opt[] => people.filter((u) => !roles.length || roles.includes(u.role)).map((u) => [String(u.id), [u.name, u.name]] as Opt) };
};
