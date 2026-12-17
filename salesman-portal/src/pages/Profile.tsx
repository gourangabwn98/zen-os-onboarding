import { ROLES, labelOf } from '../../../shared/core';
import { ChangePassword } from '../App';
import { useT } from '../i18n';
import { LangSwitch, Section, useMe } from '../ui';

export function Profile({ onSignOut }: { onSignOut(): void }) {
  const { t, tl } = useT();
  const me = useMe();
  return (
    <>
      <h1>{t('nav.profile')}</h1>
      <Section title={me.name}>
        <dl className="facts">
          <div><dt>{t('auth.email')}</dt><dd>{me.email}</dd></div>
          <div><dt>{t('profile.role')}</dt><dd>{tl(labelOf(ROLES, me.role))}</dd></div>
        </dl>
      </Section>
      <Section title={t('nav.language')}><LangSwitch /></Section>
      <ChangePassword inline onDone={() => {}} />
      <p className="muted small">{t('profile.install')}</p>
      <button type="button" className="danger big block" onClick={onSignOut}>{t('auth.signout')}</button>
    </>
  );
}
