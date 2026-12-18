/** In-app notifications (existing GET /notifications). Tapping one marks it read and opens the customer or visit. */
import { useNavigate } from 'react-router-dom';
import { api, useLoad } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Empty, Loading, when } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;
const ICON: Record<string, string> = { lead_assigned: 'user', lead_reassigned: 'users', followup_due: 'clock', followup_assigned: 'calendar', visit_correction: 'edit', visit_approved: 'check', visit_rejected: 'alert',
  approval_decided: 'shield', payment_verified: 'wallet', customer_response: 'chat', customer_requirements: 'list', new_requirement: 'spark', customer_accepted: 'box', sales_help: 'life', duplicate_lead: 'alert' };
/** Admin Panel links are mapped to the matching portal page; anything else opens Home. */
export const portalLink = (link: string) => /^\/customers\/\d+/.exec(link)?.[0] ?? /^\/visits\/\d+/.exec(link)?.[0] ?? null;

export function Notifications() {
  const { tl, lang } = useT();
  const nav = useNavigate();
  const { data, error, reload } = useLoad('/notifications', { cache: true });
  const changed = () => { reload(); window.dispatchEvent(new Event('ezx-notes-changed')); };
  const open = async (n: any) => {
    if (!n.read_at) await api('/notifications/read', { id: n.id }).catch(() => {});
    window.dispatchEvent(new Event('ezx-notes-changed'));
    const to = portalLink(n.link);
    if (to) nav(to); else reload();
  };
  return (
    <>
      <div className="row"><h1>{tl(L2('Notifications', 'Notification'))}</h1>
        {data?.unread > 0 && <button type="button" onClick={() => api('/notifications/read', {}).then(changed)}><Icon name="check" size="sm" />{tl(L2('Mark all read', 'সব পড়া হয়েছে'))}</button>}</div>
      {!data ? <Loading error={error} onRetry={reload} /> : !data.rows.length ? <Empty icon="bell" title={tl(L2('No notifications yet', 'এখনো কোনো notification নেই'))} text={tl(L2('You will be notified about new customers, approvals, corrections and payments.', 'নতুন গ্রাহক, অনুমোদন, সংশোধন ও payment-এর খবর এখানে পাবেন।'))} /> :
      <ul className="list">{data.rows.map((n: any) => (
        <li key={n.id}><button type="button" className="tcard link" style={{ width: '100%', textAlign: 'left', fontWeight: 400 }} onClick={() => open(n)}>
          <span className={`ic ${n.read_at ? 'wait' : ''}`}><Icon name={ICON[n.kind] ?? 'bell'} /></span>
          <span className="body"><span className={`title ${n.read_at ? '' : 'unread'}`}>{lang === 'bn' ? n.message_bn : n.message_en}</span><span className="xs faint">{when(n.created_at)}{!n.read_at ? ` · ${tl(L2('New', 'নতুন'))}` : ''}</span></span>
          {portalLink(n.link) && <Icon name="right" />}
        </button></li>))}</ul>}
    </>
  );
}
