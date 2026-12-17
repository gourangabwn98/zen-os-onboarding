/** The original 16-stage business process, for reference. */
import { Card, Page, useT, usePrefs } from '../ui';
import workflow from '../../../shared/workflow.json';

export function Process() {
  const t = useT();
  const { lang } = usePrefs();
  const i = lang === 'bn' ? 1 : 0;
  return (
    <Page title={t('16-stage business process', '১৬ ধাপের ব্যবসায়িক process')} sub={t('Items marked [MCR] still need a management decision.', '[MCR] চিহ্নিত বিষয়ে management-এর সিদ্ধান্ত এখনো বাকি।')}>
      {workflow.stages.map((s: any) => (
        <Card key={s.num} title={`${s.num}. ${t(s.en, s.bn)}`}>
          <p>{s.what[i]}</p>
          <p className="muted">{t('Who', 'কে করবেন')}: {s.who[i]}</p>
          <ol>{s.steps.map((x: string[], n: number) => <li key={n}>{x[i]}</li>)}</ol>
          <p><b>{t('Output', 'ফলাফল')}:</b> {s.output[i]} · <b>{t('Documents', 'Document')}:</b> {s.docs.join(', ') || '—'}</p>
          <p><b>{t('Approval', 'অনুমোদন')}:</b> {s.approval[i]}</p>
          {workflow.decisions.filter((d: any) => d.stage === s.num).map((d: any) => (
            <div className="alert info" key={d.key}><b>◆ {t(d.en, d.bn)}</b> {d.proposed && <small>({t('proposed, not yet approved', 'প্রস্তাবিত, এখনো অনুমোদিত নয়')})</small>}<br />{t('Yes', 'হ্যাঁ')} → {d.yes[i]}<br />{t('No', 'না')} → {d.no[i]}</div>
          ))}
        </Card>
      ))}
    </Page>
  );
}
