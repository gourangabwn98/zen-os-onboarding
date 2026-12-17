import { useEffect, useState } from 'react';
import { api, useLoad } from '../api';
import { useT } from '../i18n';
import { Card, ErrorBox, LangSwitch, Loading, useAccount, useAction, when } from '../ui';

const BIZ: [string, string, string, string][] = [['contact_person', 'Contact person', 'যোগাযোগের ব্যক্তি', 'text'], ['phone', 'Phone', 'Phone', 'tel'], ['email', 'Email', 'Email', 'email'], ['address', 'Address', 'ঠিকানা', 'text'], ['city', 'City', 'শহর', 'text'], ['business_type', 'Business type', 'ব্যবসার ধরন', 'text']];

export function Profile({ onSignOut }: { onSignOut(): void }) {
  const { t, lang } = useT();
  const me = useAccount();
  const { data, error, reload } = useLoad('/c/profile', { refreshOnShow: false });
  const users = useLoad('/c/users');
  const [v, setV] = useState<Record<string, any>>({});
  const [inv, setInv] = useState({ name: '', email: '' });
  const [link, setLink] = useState('');
  const [pw, setPw] = useState({ current: '', password: '' });
  const [ok, setOk] = useState('');
  const save = useAction(), invite = useAction(), pass = useAction(), prefs = useAction();
  useEffect(() => { if (data) setV(Object.fromEntries(BIZ.map(([k]) => [k, data[k] ?? '']))); }, [data]);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const pref = (body: object) => prefs.run(async () => { await api('/c/preferences', body, 'PUT'); reload(); });
  return <div className="fade">
    <h1>{t('pro.title')}</h1>
    <p className="muted">{me.name} · {me.email} · {t(me.role === 'owner' ? 'pro.owner' : 'pro.member')}</p>
    <div className="grid2" style={{ marginTop: 14 }}>
      <Card title={`🏢 ${t('pro.business')}`}>
        <p><b>{data.business_name || data.restaurant_name}</b></p>
        <form onSubmit={(e) => { e.preventDefault(); save.run(async () => { await api('/c/profile', v, 'PUT'); setOk('biz'); reload(); }); }}>
          <div className="fields">{BIZ.map(([k, en, bn, type]) => <div key={k} className="field"><label htmlFor={`b-${k}`}>{lang === 'bn' ? bn : en}</label><input id={`b-${k}`} type={type} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>)}</div>
          <ErrorBox error={save.error} />{ok === 'biz' && <div className="alert good">{t('pro.saved')}</div>}
          <button type="submit" className="primary" disabled={save.busy}>{t('common.save')}</button>
        </form>
      </Card>
      <div>
        <Card title={`🌐 ${t('pro.language')}`}><LangSwitch /></Card>
        <Card title={`🔔 ${t('pro.notify')}`}>
          <label className="action" style={{ cursor: 'pointer' }}><input type="checkbox" style={{ width: 22, height: 22, minHeight: 0 }} checked={data.preferences.email_enabled} onChange={(e) => pref({ email_enabled: e.target.checked })} /><span className="grow">{t('pro.email')}</span></label>
          <label className="action" style={{ cursor: 'pointer' }}><input type="checkbox" style={{ width: 22, height: 22, minHeight: 0 }} checked={data.preferences.whatsapp_consent} onChange={(e) => pref({ whatsapp_consent: e.target.checked })} /><span className="grow">{t('pro.wa')}</span></label>
          <ErrorBox error={prefs.error} />
        </Card>
      </div>
    </div>
    <Card title={`👥 ${t('pro.users')}`}>
      {!users.data ? <Loading error={users.error} /> : <>
        <ul className="list">{users.data.users.map((u: any) => <li key={u.id} className="item"><span className="grow"><b>{u.name}</b><span className="muted small">{u.email} · {t(u.role === 'owner' ? 'pro.owner' : 'pro.member')}{u.last_login_at ? ` · ${when(u.last_login_at)}` : ''}</span></span>
          {users.data.can_manage && u.id !== me.id && <button type="button" className={u.active ? 'danger' : ''} onClick={() => api(`/c/users/${u.id}/active`, { active: !u.active }).then(users.reload)}>{t(u.active ? 'pro.deactivate' : 'pro.activate')}</button>}</li>)}
          {users.data.invites.map((i: any) => <li key={`i${i.id}`} className="item"><span className="grow"><b>{i.name}</b><span className="muted small">{i.email} · ✉️ {when(i.expires_at)}</span></span></li>)}</ul>
        {users.data.can_manage && <form onSubmit={(e) => { e.preventDefault(); invite.run(async () => { const r = await api('/c/users/invite', inv); setLink(r.link); setInv({ name: '', email: '' }); users.reload(); }); }} style={{ marginTop: 12 }}>
          <h3>{t('pro.invite')}</h3>
          <div className="fields"><div className="field"><label htmlFor="in-n">{t('act.name')}</label><input id="in-n" value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} required /></div>
            <div className="field"><label htmlFor="in-e">{t('auth.email')}</label><input id="in-e" type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} required /></div></div>
          <ErrorBox error={invite.error} />
          {link && <div className="alert warn"><span>{t('pro.inviteSent')}</span><code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{link}</code></div>}
          <button type="submit" disabled={invite.busy}>✉️ {t('pro.invite')}</button>
        </form>}
      </>}
    </Card>
    <Card title={`🔐 ${t('pro.security')}`}>
      <form onSubmit={(e) => { e.preventDefault(); pass.run(async () => { await api('/c/auth/change-password', pw); setPw({ current: '', password: '' }); setOk('pw'); }); }}>
        <div className="fields"><div className="field"><label htmlFor="pw-c">{t('pro.current')}</label><input id="pw-c" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></div>
          <div className="field"><label htmlFor="pw-n">{t('act.pw')}</label><input id="pw-n" type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} required /></div></div>
        <ErrorBox error={pass.error} />{ok === 'pw' && <div className="alert good">{t('pro.saved')}</div>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}><button type="submit" className="primary" disabled={pass.busy}>{t('pro.change')}</button>
          <button type="button" onClick={() => api('/c/auth/logout-everywhere', {}).finally(onSignOut)}>{t('pro.everywhere')}</button>
          <button type="button" className="danger" onClick={onSignOut}>{t('auth.signout')}</button></div>
      </form>
    </Card>
  </div>;
}
