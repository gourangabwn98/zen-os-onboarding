import { Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { lazyPage } from '../../shared/swr';
import { PasswordInput } from '../../shared/password';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, useLoad } from './api';
import { usePrefs, useT, type Key } from './i18n';
import { AccountContext, ErrorBox, LangSwitch, Loading, useAction, type Account } from './ui';
import { Home } from './pages/Home';
/* Pages other than Home are downloaded when first opened (smaller first load). */
const page = lazyPage;
const Project = page(() => import('./pages/Project'), 'Project');
const Requirements = page(() => import('./pages/Requirements'), 'Requirements');
const Documents = page(() => import('./pages/Documents'), 'Documents');
const Proposals = page(() => import('./pages/Proposals'), 'Proposals');
const Billing = page(() => import('./pages/Billing'), 'Billing');
const Support = page(() => import('./pages/Support'), 'Support');
const TicketView = page(() => import('./pages/Support'), 'TicketView');
const Buy = page(() => import('./pages/Shop'), 'Buy');
const PaymentResult = page(() => import('./pages/Shop'), 'PaymentResult');
const Profile = page(() => import('./pages/Profile'), 'Profile');

const Brand = ({ light }: { light?: boolean }) => {
  const { t } = useT();
  return <div className="brand"><img src="/customer/icon.svg" alt="" width={34} height={34} /><div style={light ? { color: '#fff' } : undefined}>eZentix<small>{t('app')}</small></div></div>;
};

function AuthFrame({ children, title, sub }: { children: ReactNode; title: string; sub: string }) {
  return <div className="auth"><div className="auth-lang"><LangSwitch /></div>
    <div className="auth-card fade"><div className="hero"><Brand light /><h1 style={{ marginTop: 18 }}>{title}</h1><p className="muted">{sub}</p></div>{children}</div></div>;
}

function Login({ onDone }: { onDone(a: Account): void }) {
  const { t } = useT();
  const [v, set] = useState({ email: '', password: '' });
  const { busy, error, run } = useAction();
  return <AuthFrame title={t('auth.title')} sub={t('auth.sub')}>
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); run(async () => onDone(await api<Account>('/c/auth/login', v))); }}>
      <div className="field"><label htmlFor="email">{t('auth.email')}</label><input id="email" type="email" autoComplete="username" value={v.email} onChange={(e) => set({ ...v, email: e.target.value })} required /></div>
      <div className="field"><label htmlFor="password">{t('auth.password')}</label><PasswordInput id="password" autoComplete="current-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} required /></div>
      <ErrorBox error={error} />
      <button className="primary big" type="submit" disabled={busy}>{t('auth.signin')} →</button>
      <p className="muted small">{t('auth.help')}</p>
      <NavLink to="/buy" className="btn">🛍️ {t('shop.open')}</NavLink>
    </form>
  </AuthFrame>;
}

function Activate({ onDone }: { onDone(a: Account): void }) {
  const { t, lang } = useT();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const token = params.get('token') ?? '';
  const { data: invite, error: inviteError } = useLoad(token ? `/c/auth/invite?token=${encodeURIComponent(token)}` : null, { refreshOnShow: false });
  const [v, set] = useState({ name: '', password: '' });
  const { busy, error, run } = useAction();
  useEffect(() => { if (invite?.name) set((s) => ({ ...s, name: s.name || invite.name })); }, [invite]);
  return <AuthFrame title={t('act.title')} sub={invite?.business ? `${invite.business} · ${invite.email}` : t('act.sub')}>
    <form onSubmit={(e) => { e.preventDefault(); run(async () => { const a = await api<Account>('/c/auth/activate', { token, ...v, language: lang }); onDone(a); nav('/', { replace: true }); }); }}>
      {(!token || inviteError) && <ErrorBox error={inviteError ?? undefined} />}
      <div className="field"><label htmlFor="name">{t('act.name')}</label><input id="name" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} autoComplete="name" /></div>
      <div className="field"><label htmlFor="np">{t('act.pw')}</label><input id="np" type="password" autoComplete="new-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} required /></div>
      <ErrorBox error={error} />
      <button className="primary big" type="submit" disabled={busy || !token}>{t('act.go')}</button>
    </form>
  </AuthFrame>;
}

const NAV: [string, string, Key][] = [['/', '🏠', 'nav.home'], ['/project', '🧭', 'nav.project'], ['/requirements', '📝', 'nav.requirements'], ['/documents', '📁', 'nav.documents'],
  ['/proposals', '📄', 'nav.proposals'], ['/billing', '💳', 'nav.billing'], ['/support', '💬', 'nav.support'], ['/profile', '👤', 'nav.profile']];
const MOBILE: [string, string, Key][] = [['/', '🏠', 'nav.home'], ['/project', '🧭', 'nav.project'], ['/documents', '📁', 'nav.documents'], ['/support', '💬', 'nav.support'], ['/more', '☰', 'nav.more']];

function More() {
  const { t } = useT();
  return <div className="fade"><h1>{t('nav.more')}</h1><div className="card">{NAV.filter(([to]) => !MOBILE.some((m) => m[0] === to)).map(([to, ic, k]) =>
    <NavLink key={to} to={to} className="action"><span className="chip" aria-hidden>{ic}</span><span className="grow"><b>{t(k)}</b></span>›</NavLink>)}</div></div>;
}

function Shell({ account, signOut }: { account: Account; signOut(): void }) {
  const { t } = useT();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const notes = useLoad('/c/notifications', { cache: true });
  return <AccountContext.Provider value={account}>
    <div className="shell">
      <nav className="side" aria-label="Main">
        <Brand light />
        {NAV.map(([to, ic, k]) => <NavLink key={to} to={to} end={to === '/'}><span aria-hidden>{ic}</span>{t(k)}</NavLink>)}
        <div className="spacer" />
        <div className="who">{account.name}<br />{account.customer.business_name || account.customer.restaurant_name}</div>
        <a href="#" onClick={(e) => { e.preventDefault(); signOut(); }}><span aria-hidden>↩</span>{t('auth.signout')}</a>
      </nav>
      <div style={{ minWidth: 0 }}>
        <header className="top"><Brand /><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <NavLink to="/" className="btn ghost" aria-label={t('common.notifications')} style={{ position: 'relative', minWidth: 48 }}>🔔{notes.data?.unread ? <span className="dot">{notes.data.unread}</span> : null}</NavLink>
          <LangSwitch /></div></header>
        <main>
          <Suspense fallback={<Loading />}><Routes>
            <Route path="/" element={<Home notifications={notes} />} />
            <Route path="/project" element={<Project />} />
            <Route path="/requirements" element={<Requirements />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/proposals" element={<Proposals />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="/support" element={<Support />} />
            <Route path="/support/:id" element={<TicketView />} />
            <Route path="/profile" element={<Profile onSignOut={signOut} />} />
            <Route path="/more" element={<More />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes></Suspense>
        </main>
        <nav className="bottom" aria-label="Main">{MOBILE.map(([to, ic, k]) => <NavLink key={to} to={to} end={to === '/'}><span className="ic" aria-hidden>{ic}</span>{t(k)}</NavLink>)}</nav>
      </div>
    </div>
  </AccountContext.Provider>;
}

export function App() {
  const { t } = useT();
  const { setLang } = usePrefs();
  const loc = useLocation();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const signedIn = (a: Account) => { setAccount(a); if (a.language) setLang(a.language); };
  useEffect(() => {
    api<Account>('/c/auth/me').then(signedIn).catch(() => setAccount(null));
    const out = () => setAccount(null);
    window.addEventListener('ezx-customer-signed-out', out);
    return () => window.removeEventListener('ezx-customer-signed-out', out);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const signOut = () => api('/c/auth/logout', {}).finally(() => setAccount(null));
  if (loc.pathname === '/activate') return <Activate onDone={signedIn} />;
  // Anyone can buy and see a payment result; neither waits for, or needs, a sign-in.
  if (loc.pathname === '/buy' || loc.pathname.startsWith('/payment/')) return <Suspense fallback={<Loading />}><Routes>
    <Route path="/buy" element={<Buy signedIn={!!account} />} /><Route path="/payment/:token" element={<PaymentResult signedIn={!!account} />} />
    <Route path="*" element={<Navigate to="/buy" replace />} />
  </Routes></Suspense>;
  if (account === undefined) return <div className="auth"><p className="muted">{t('common.loading')}</p></div>;
  if (!account) return <Login onDone={signedIn} />;
  return <Shell account={account} signOut={signOut} />;
}
