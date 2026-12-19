import { Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { lazyPage } from '../../shared/swr';
import { PasswordInput } from '../../shared/password';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api, AuthContext, ErrorBox, LangToggle, Loading, useAction, useLoad, useT, type Me, type Person } from './ui';
import { labelOf, ROLES } from '../../shared/core';
import { Dashboard } from './pages/dashboard';
/* Pages other than the dashboard are downloaded when first opened (smaller first load). */
const page = lazyPage;
const Reports = page(() => import('./pages/dashboard'), 'Reports');
const Customer = page(() => import('./pages/customers'), 'Customer');
const Customers = page(() => import('./pages/customers'), 'Customers');
const Followups = page(() => import('./pages/customers'), 'Followups');
const NewLead = page(() => import('./pages/customers'), 'NewLead');
const Visit = page(() => import('./pages/visit'), 'Visit');
const Crd = page(() => import('./pages/documents'), 'Crd');
const Invoice = page(() => import('./pages/documents'), 'Invoice');
const Invoices = page(() => import('./pages/documents'), 'Invoices');
const Quotation = page(() => import('./pages/documents'), 'Quotation');
const Project = page(() => import('./pages/projects'), 'Project');
const Projects = page(() => import('./pages/projects'), 'Projects');
const Approvals = page(() => import('./pages/ops'), 'Approvals');
const Notifications = page(() => import('./pages/ops'), 'Notifications');
const Ticket = page(() => import('./pages/ops'), 'Ticket');
const Payments = page(() => import('./pages/payments'), 'Payments');
const Payment = page(() => import('./pages/payments'), 'Payment');
const Tickets = page(() => import('./pages/ops'), 'Tickets');
const AuditLog = page(() => import('./pages/admin'), 'AuditLog');
const Employee = page(() => import('./pages/admin'), 'Employee');
const Employees = page(() => import('./pages/admin'), 'Employees');
const Roles = page(() => import('./pages/admin'), 'Roles');
const Process = page(() => import('./pages/process'), 'Process');
const SalesTeam = page(() => import('./pages/salesteam'), 'SalesTeam');
const SalesVisit = page(() => import('./pages/salesteam'), 'SalesVisit');
const CommunicationCenter = page(() => import('./pages/customerportal'), 'CommunicationCenter');

function AuthShell({ children }: { children: ReactNode }) {
  return <div className="login"><header><LangToggle /></header><main>{children}</main></div>;
}

function Login({ onDone }: { onDone(me: Me): void }) {
  const t = useT();
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [v, set] = useState({ email: '', password: '', token: '' });
  const [sent, setSent] = useState('');
  const { busy, error, run, setError } = useAction();
  const go = (m: typeof mode) => { setMode(m); setSent(''); setError(null); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'login') onDone(await api<Me>('/auth/login', v));
      else if (mode === 'forgot') { await api('/auth/forgot', { email: v.email }); setSent(t('If the account exists, your administrator has been told. Ask them for a reset code.', 'Account থাকলে administrator-কে জানানো হয়েছে। তাঁর কাছ থেকে reset code নিন।')); }
      else { await api('/auth/reset', v); set({ ...v, password: '', token: '' }); go('login'); setSent(t('Password changed. Sign in now.', 'Password বদলেছে। এবার sign in করুন।')); }
    });
  };
  const input = (key: keyof typeof v, label: string, type = 'text', auto?: string) => <div className="field"><label htmlFor={key}>{label}</label><input id={key} name={key} type={type} autoComplete={auto} value={v[key]} onChange={(e) => set({ ...v, [key]: e.target.value })} required /></div>;
  return (
    <AuthShell>
      <div className="card">
        <h1>Zen OS</h1><p className="muted">eZentix Labs LLP · {t('employee, Sales and Client Operations', 'কর্মী, বিক্রি ও গ্রাহক পরিচালনা')}</p>
        <form onSubmit={submit}>
          {mode !== 'reset' && input('email', t('Email', 'Email'), 'email', 'username')}
          {mode === 'reset' && input('token', t('Reset code from your administrator', 'Administrator-এর দেওয়া reset code'))}
          {mode === 'login' && <div className="field"><label htmlFor="password">{t('Password', 'Password')}</label><PasswordInput id="password" name="password" autoComplete="current-password" value={v.password} onChange={(e) => set({ ...v, password: e.target.value })} required /></div>}
          {mode === 'reset' && input('password', t('New password (10+ characters, letters and numbers)', 'নতুন password (১০+ অক্ষর, letter ও সংখ্যা)'), 'password', 'new-password')}
          <ErrorBox error={error} />
          {sent && <div className="alert good">{sent}</div>}
          <button className="primary" type="submit" disabled={busy}>{mode === 'login' ? t('Sign in', 'Sign in') : mode === 'forgot' ? t('Ask for a reset', 'Reset চান') : t('Set new password', 'নতুন password দিন')}</button>
        </form>
        <div className="actions">
          {mode !== 'login' ? <button type="button" onClick={() => go('login')}>{t('Back to sign in', 'Sign in-এ ফিরুন')}</button> : <><button type="button" onClick={() => go('forgot')}>{t('Forgot password', 'Password ভুলে গেছি')}</button><button type="button" onClick={() => go('reset')}>{t('I have a reset code', 'আমার কাছে reset code আছে')}</button></>}
        </div>
      </div>
    </AuthShell>
  );
}

function ChangePassword({ onDone }: { onDone(): void }) {
  const t = useT();
  const [v, set] = useState({ current: '', password: '' });
  const { busy, error, run } = useAction();
  return (
    <AuthShell>
      <div className="card">
        <h1>{t('Set your own password', 'নিজের password দিন')}</h1>
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/auth/change-password', v); onDone(); }); }}>
          {(['current', 'password'] as const).map((k) => <div className="field" key={k}><label htmlFor={k}>{k === 'current' ? t('Temporary password', 'অস্থায়ী password') : t('New password (10+ characters, letters and numbers)', 'নতুন password (১০+ অক্ষর, letter ও সংখ্যা)')}</label><input id={k} type="password" value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} required /></div>)}
          <ErrorBox error={error} />
          <button className="primary" type="submit" disabled={busy}>{t('Save', 'Save করুন')}</button>
        </form>
      </div>
    </AuthShell>
  );
}

function Shell({ me, signOut }: { me: Me; signOut(): void }) {
  const t = useT();
  const location = useLocation();
  const [menu, setMenu] = useState(false);
  const { data: people } = useLoad<Person[]>('/directory', { cache: true });
  const notes = useLoad('/notifications/unread', { cache: true }); // count only: the badge does not need the list
  useEffect(() => { setMenu(false); notes.reload(); window.scrollTo(0, 0); }, [location.pathname]); // eslint-disable-line
  const can = (p?: string) => !p || me.permissions.includes(p);
  const nav: [string, [string, string, string?, number?][]][] = [
    [t('Work', 'কাজ'), [['/', t('Dashboard', 'Dashboard')], ['/customers', t('Leads & customers', 'Lead ও গ্রাহক')], ['/followups', t('Follow-ups', 'Follow-up')], ['/sales-team', t('Sales team', 'Sales team'), 'sales.review'], ['/approvals', t('Approvals', 'অনুমোদন')], ['/notifications', t('Notifications', 'Notification'), undefined, notes.data?.unread]]],
    [t('Delivery', 'Delivery'), [['/projects', t('Projects', 'Project')], ['/tickets', t('Support tickets', 'Support ticket')], ['/invoices', t('Invoices', 'Invoice'), 'invoice.view'], ['/payments', t('Online payments', 'Online payment'), 'payments.view'], ['/reports', t('Reports', 'Report'), 'reports.view']]],
    [t('Company', 'কোম্পানি'), [['/communication', t('Communication Center', 'যোগাযোগ কেন্দ্র'), 'comms.manage'], ['/process', t('16-stage process', '১৬ ধাপের process')], ['/employees', t('Employees', 'কর্মী'), 'employees.view'], ['/roles', t('Roles & approvals', 'Role ও অনুমোদন'), 'roles.manage'], ['/audit', t('Audit log', 'Audit log'), 'audit.view']]],
  ];
  return (
    <AuthContext.Provider value={{ me, people: people ?? [] }}>
      <div className="shell">
        <nav className={`side ${menu ? 'open' : ''}`} aria-label={t('Main menu', 'মূল menu')}>
          <div className="brand">eZentix Labs LLP<small>Zen OS</small></div>
          {nav.map(([group, items]) => <div key={group}><div className="group">{group}</div>{items.filter((i) => can(i[2]) || (i[0] === '/employees' && can('users.manage')) || (i[0] === '/payments' && (can('payments.manage') || can('products.manage')))).map(([to, label, , count]) => <NavLink key={to} to={to} end={to === '/'} data-testid={`nav-${to.slice(1) || 'home'}`}>{label}{!!count && <span className="count">{count}</span>}</NavLink>)}</div>)}
          <div className="group">{me.name}</div>
          <NavLink to={`/employees/${me.id}`}>{t('My profile', 'আমার profile')}</NavLink>
          <a href="#" onClick={(e) => { e.preventDefault(); signOut(); }}>{t('Sign out', 'Sign out')}</a>
        </nav>
        <div style={{ minWidth: 0 }} onClick={() => menu && setMenu(false)}>
          <header className="top">
            <button type="button" className="icon menu" aria-label={t('Menu', 'Menu')} onClick={(e) => { e.stopPropagation(); setMenu(!menu); }}>☰</button>
            <span className="who">{me.name} · {t(labelOf(ROLES, me.role))}</span>
            <LangToggle />
          </header>
          <main>
            <Suspense fallback={<Loading />}><Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/customers" element={<Customers />} />
              <Route path="/customers/new" element={<NewLead />} />
              <Route path="/customers/:id" element={<Customer />} />
              <Route path="/visits/:id" element={<Visit />} />
              <Route path="/followups" element={<Followups />} />
              <Route path="/sales-team" element={<SalesTeam />} />
              <Route path="/communication" element={<CommunicationCenter />} />
              <Route path="/sales-team/visits/:id" element={<SalesVisit />} />
              <Route path="/crds/:id" element={<Crd />} />
              <Route path="/quotations/:id" element={<Quotation />} />
              <Route path="/approvals" element={<Approvals />} />
              <Route path="/notifications" element={<Notifications onRead={notes.reload} />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/projects/:id" element={<Project />} />
              <Route path="/tickets" element={<Tickets />} />
              <Route path="/tickets/:id" element={<Ticket />} />
              <Route path="/invoices" element={<Invoices />} />
              <Route path="/invoices/:id" element={<Invoice />} />
              <Route path="/payments" element={<Payments />} />
              <Route path="/payments/:id" element={<Payment />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/process" element={<Process />} />
              <Route path="/employees" element={<Employees />} />
              <Route path="/employees/:id" element={<Employee />} />
              <Route path="/roles" element={<Roles />} />
              <Route path="/audit" element={<AuditLog />} />
              <Route path="*" element={<p>{t('Page not found.', 'Page পাওয়া যায়নি।')}</p>} />
            </Routes></Suspense>
          </main>
        </div>
      </div>
    </AuthContext.Provider>
  );
}

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const load = () => api<Me>('/auth/me').then(setMe).catch(() => setMe(null));
  useEffect(() => {
    load();
    const out = () => setMe(null);
    window.addEventListener('ezx-signed-out', out);
    return () => window.removeEventListener('ezx-signed-out', out);
  }, []);
  if (me === undefined) return <AuthShell><p className="muted">…</p></AuthShell>;
  if (!me) return <Login onDone={setMe} />;
  if (me.must_change_password) return <ChangePassword onDone={load} />;
  return <Shell me={me} signOut={() => api('/auth/logout', {}).finally(() => setMe(null))} />;
}
