import { Link } from 'react-router-dom';
import { ROLES, labelOf } from '../../../shared/core';
import { ChangePassword } from '../App';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { LangSwitch, Section, initials, useMe } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;

export function Profile({ onSignOut }: { onSignOut(): void }) {
  const { t, tl } = useT();
  const me = useMe();
  const links: [string, string, readonly [string, string], readonly [string, string]][] = [
    ['/help', 'book', L2('Help & Learning', 'সাহায্য ও শেখা'), L2('Step-by-step guides and sales scripts', 'ধাপে ধাপে নির্দেশিকা ও কথা বলার নমুনা')],
    ['/welcome', 'play', L2('Replay the introduction', 'পরিচিতি আবার দেখুন'), L2('The 5-screen tutorial with practice', 'অনুশীলনসহ ৫ screen-এর tutorial')],
    ['/performance', 'chart', L2('My performance', 'আমার কাজের হিসাব'), L2('Your work over the last 8 weeks', 'গত ৮ সপ্তাহের কাজ')],
    ['/notifications', 'bell', L2('Notifications', 'Notification'), L2('Assignments, approvals and reminders', 'দায়িত্ব, অনুমোদন ও reminder')],
  ];
  return (
    <>
      <div className="wshead"><div className="hstack"><span className="avatar">{initials(me.name)}</span><div className="grow"><h1 style={{ margin: 0 }}>{me.name}</h1><div className="small muted">{tl(labelOf(ROLES, me.role))}</div><div className="xs faint">{me.email}</div></div></div></div>
      <div className="help-grid">{links.map(([to, ic, title, sub]) => <Link key={to} to={to}><span className="ic"><Icon name={ic} /></span><span className="grow"><span style={{ display: 'block' }}>{tl(title)}</span><span className="xs muted" style={{ fontWeight: 400 }}>{tl(sub)}</span></span><Icon name="right" /></Link>)}</div>
      <Section title={<span className="hstack"><Icon name="globe" size="sm" />{t('nav.language')}</span>}>
        <p className="muted small">{tl(L2('Saved to your account, so it follows you to any phone. Switching never clears what you have typed.', 'আপনার account-এ save হয়, তাই যেকোনো phone-এ একই থাকবে। ভাষা বদলালে লেখা মুছে যায় না।'))}</p>
        <LangSwitch />
      </Section>
      <ChangePassword inline onDone={() => {}} />
      <p className="muted small">{t('profile.install')}</p>
      <button type="button" className="danger big block" onClick={onSignOut}><Icon name="logout" size="sm" />{t('auth.signout')}</button>
    </>
  );
}
