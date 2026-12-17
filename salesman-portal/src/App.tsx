import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api';
import { usePrefs, useT } from './i18n';
import { ErrorBox, LangSwitch, MeContext, useAction, type Me } from './ui';
import { Home } from './pages/Home';
import { CustomerDetail, Customers, NewCustomer, PickCustomer } from './pages/Customers';
import { VisitWizard } from './pages/Visit';
import { Tasks } from './pages/Tasks';
import { Profile } from './pages/Profile';

function Brand() {
  const { t } = useT();
  return <div className="brand"><img src="/sales/icon.svg" alt="" width={30} height={30} /><div>{t('app')}<small>{t('company')}</small></div></div>;
}

function Login({ onDone }: { onDone(me: Me): void }) {
  const { t } = useT();
  const [v, set] = useState({ email: '', password: '' });
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => { e.preventDefault(); run(async () => onDone(await api<Me>('/auth/login', v))); };
  return (
    <div className="auth">
      <header><Brand /><LangSwitch /></header>
      <form className="card" onSubmit={submit}>
        <h1>{t('auth.title')}</h1>
        <p className="muted">{t('auth.sub')}</p>
        <div className="field"><label htmlFor="email">{t('auth.email')}</label><input id="email" type="email" autoComplete="username" inputMode="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} required /></div>
        <div className="field"><label htmlFor="password">{t('auth.password')}</label><input id="password" type="password" autoComplete="current-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} required /></div>
        <ErrorBox error={error} />
        <button className="primary big" type="submit" disabled={busy}>{t('auth.signin')}</button>
        <p className="muted small">{t('auth.forgot')}</p>
      </form>
    </div>
  );
}

export function ChangePassword({ onDone, inline }: { onDone(): void; inline?: boolean }) {
  const { t } = useT();
  const [v, set] = useState({ current: '', password: '' });
  const [ok, setOk] = useState(false);
  const { busy, error, run } = useAction();
  const form = (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/auth/change-password', v); set({ current: '', password: '' }); setOk(true); onDone(); }); }}>
      <h2>{inline ? t('auth.changePassword') : t('auth.setPassword')}</h2>
      <div className="field"><label htmlFor="cur">{t('auth.tempPassword')}</label><input id="cur" type="password" autoComplete="current-password" value={v.current} onChange={(e) => set({ ...v, current: e.target.value })} required /></div>
      <div className="field"><label htmlFor="np">{t('auth.newPassword')}</label><input id="np" type="password" autoComplete="new-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} required /></div>
      <ErrorBox error={error} />
      {ok && <div className="alert good">{t('auth.passwordChanged')}</div>}
      <button className="primary big" type="submit" disabled={busy}>{t('common.save')}</button>
    </form>
  );
  return inline ? form : <div className="auth"><header><Brand /><LangSwitch /></header>{form}</div>;
}

function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const { t } = useT();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const inVisit = loc.pathname.startsWith('/visits/');
  const tabs: [string, string, string][] = [['/', '⌂', t('nav.home')], ['/customers', '☰', t('nav.customers')], ['/new', '+', t('nav.new')], ['/tasks', '✓', t('nav.tasks')], ['/profile', '☺', t('nav.profile')]];
  return (
    <MeContext.Provider value={me}>
      <div className={`app ${inVisit ? 'in-visit' : ''}`}>
        <header className="top"><Brand /><LangSwitch /></header>
        <main>{children}</main>
        {!inVisit && <nav className="bottom" aria-label={t('nav.home')}>
          {tabs.map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/'} className={to === '/new' ? 'fab' : ''}><span aria-hidden>{icon}</span>{label}</NavLink>)}
        </nav>}
      </div>
    </MeContext.Provider>
  );
}

export function App() {
  const { t } = useT();
  const { setLang } = usePrefs();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const signedIn = (u: Me) => { setMe(u); if (u.language) setLang(u.language); };
  const load = () => api<Me>('/auth/me').then(signedIn).catch(() => setMe(null));
  useEffect(() => {
    load();
    const out = () => setMe(null);
    window.addEventListener('ezx-signed-out', out);
    return () => window.removeEventListener('ezx-signed-out', out);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const signOut = () => api('/auth/logout', {}).finally(() => setMe(null));
  if (me === undefined) return <div className="auth"><p className="muted center">{t('common.loading')}</p></div>;
  if (!me) return <Login onDone={signedIn} />;
  if (me.must_change_password) return <ChangePassword onDone={load} />;
  if (!me.permissions.includes('visits.create'))
    return <div className="auth"><header><Brand /><LangSwitch /></header><div className="card"><p>{t('auth.notSales')}</p><div className="actions"><a className="button primary" href="/">{t('auth.openAdmin')}</a><button type="button" onClick={signOut}>{t('auth.signout')}</button></div></div></div>;
  return (
    <Shell me={me}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/customers/new" element={<NewCustomer />} />
        <Route path="/customers/:id" element={<CustomerDetail />} />
        <Route path="/new" element={<PickCustomer />} />
        <Route path="/visits/:id" element={<VisitWizard />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/profile" element={<Profile onSignOut={signOut} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
