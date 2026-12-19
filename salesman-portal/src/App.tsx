import { Suspense, useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { lazyPage } from '../../shared/swr';
import { PasswordInput } from '../../shared/password';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api';
import { usePrefs, useT } from './i18n';
import { Icon } from './icons';
import { ErrorBox, LangSwitch, Loading, MeContext, useAction, type Me } from './ui';
import { Home } from './pages/Home';

/* Pages other than Home are downloaded when first opened (smaller first load on mobile data). */
const page = lazyPage;
const Customers = page(() => import('./pages/Customers'), 'Customers');
const NewCustomer = page(() => import('./pages/Customers'), 'NewCustomer');
const PickCustomer = page(() => import('./pages/Customers'), 'PickCustomer');
const Workspace = page(() => import('./pages/Workspace'), 'Workspace');
const VisitWizard = page(() => import('./pages/Visit'), 'VisitWizard');
const Tasks = page(() => import('./pages/Tasks'), 'Tasks');
const Followups = page(() => import('./pages/Followups'), 'Followups');
const Notifications = page(() => import('./pages/Notifications'), 'Notifications');
const Profile = page(() => import('./pages/Profile'), 'Profile');
const Help = page(() => import('./pages/Help'), 'Help');
const HelpArticle = page(() => import('./pages/Help'), 'HelpArticle');
const Performance = page(() => import('./pages/Performance'), 'Performance');
const Onboarding = page(() => import('./pages/Onboarding'), 'Onboarding');

function Brand() {
  const { t } = useT();
  return <div className="brand"><span className="logo"><Icon name="spark" /></span><div>{t('app')}<small>{t('company')}</small></div></div>;
}

function Login({ onDone }: { onDone(me: Me): void }) {
  const { t } = useT();
  const [v, set] = useState({ email: '', password: '' });
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent) => { e.preventDefault(); run(async () => onDone(await api<Me>('/auth/login', v))); };
  return (
    <div className="auth">
      <header className="auth-head"><Brand /><LangSwitch /></header>
      <form className="card" onSubmit={submit}>
        <h1>{t('auth.title')}</h1>
        <p className="muted">{t('auth.sub')}</p>
        <div className="field"><label htmlFor="email">{t('auth.email')}</label><input id="email" type="email" autoComplete="username" inputMode="email" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} required /></div>
        <div className="field"><label htmlFor="password">{t('auth.password')}</label><PasswordInput id="password" autoComplete="current-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} required /></div>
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
  return inline ? form : <div className="auth"><header className="auth-head"><Brand /><LangSwitch /></header>{form}</div>;
}

/** Unread notifications for the bell, refreshed on every page change and when the app comes back to the front. */
function useUnread(path: string) {
  const [n, setN] = useState(0);
  const load = useCallback(() => { api('/notifications/unread').then((r) => setN(r.unread ?? 0)).catch(() => {}); }, []);
  useEffect(load, [path, load]);
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('ezx-notes-changed', load);
    return () => { document.removeEventListener('visibilitychange', onShow); window.removeEventListener('ezx-notes-changed', load); };
  }, [load]);
  return n;
}

function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const { t, tl } = useT();
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const focus = loc.pathname.startsWith('/visits/'); // the guided visit is distraction-free
  const unread = useUnread(loc.pathname);
  const tabs: [string, string, string][] = [['/', 'home', t('nav.home')], ['/customers', 'users', tl(['Customers', 'গ্রাহক'])], ['/tasks', 'tasks', t('nav.tasks')], ['/followups', 'calendar', tl(['Follow-ups', 'Follow-up'])], ['/profile', 'user', t('nav.profile')]];
  const more: [string, string, string][] = [['/notifications', 'bell', t('nav.notifications')], ['/performance', 'chart', tl(['My performance', 'আমার কাজের হিসাব'])], ['/help', 'book', tl(['Help & Learning', 'সাহায্য ও শেখা'])]];
  return (
    <MeContext.Provider value={me}>
      <div className={`app ${focus ? 'focus' : ''}`}>
        {!focus && <nav className="sidenav" aria-label={tl(['Main menu', 'প্রধান menu'])}>
          <Brand />
          {[...tabs, ...more].map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/'}><Icon name={icon} />{label}{to === '/notifications' && unread > 0 && <span className="count">{unread}</span>}</NavLink>)}
          <div className="foot">eZentix Labs LLP</div>
        </nav>}
        <div className="content">
          <header className="topbar">
            <Brand />
            <span className="spacer" />
            {!focus && <button type="button" className="iconbtn" onClick={() => nav('/notifications')} aria-label={`${t('nav.notifications')}${unread ? ` (${unread})` : ''}`}>
              <Icon name="bell" />{unread > 0 && <span className="dot">{unread > 99 ? '99+' : unread}</span>}
            </button>}
            <LangSwitch />
          </header>
          <main><Suspense fallback={<Loading />}>{children}</Suspense></main>
        </div>
        {!focus && <nav className="bottomnav" aria-label={tl(['Main menu', 'প্রধান menu'])}>
          {tabs.map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/'}><span className="pill"><Icon name={icon} /></span>{label}</NavLink>)}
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
  if (me === undefined) return <div className="auth"><div className="skeleton" style={{ maxWidth: 440, margin: '20vh auto' }} /></div>;
  if (!me) return <Login onDone={signedIn} />;
  if (me.must_change_password) return <ChangePassword onDone={load} />;
  if (!me.permissions.includes('visits.create'))
    return <div className="auth"><header className="auth-head"><Brand /><LangSwitch /></header><div className="card"><p>{t('auth.notSales')}</p><div className="actions"><a className="button primary" href="/">{t('auth.openAdmin')}</a><button type="button" onClick={signOut}>{t('auth.signout')}</button></div></div></div>;
  const finished = (at: string | null) => setMe({ ...me, onboarded_at: at });
  // First sign-in: the guided introduction comes before anything else. Completion is stored on the server.
  if (!me.onboarded_at) return <MeContext.Provider value={me}><Suspense fallback={<Loading />}><Onboarding onFinish={finished} /></Suspense></MeContext.Provider>;
  return (
    <Shell me={me}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/customers/new" element={<NewCustomer />} />
        <Route path="/customers/:id" element={<Workspace />} />
        <Route path="/new" element={<PickCustomer />} />
        <Route path="/visits/:id" element={<VisitWizard />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/followups" element={<Followups />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/performance" element={<Performance />} />
        <Route path="/help" element={<Help />} />
        <Route path="/help/:key" element={<HelpArticle />} />
        <Route path="/welcome" element={<Onboarding replay onFinish={finished} />} />
        <Route path="/profile" element={<Profile onSignOut={signOut} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
