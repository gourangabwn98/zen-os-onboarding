import { PAYMENT_STATUS, labelOf } from '../../../shared/core';
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Card, Empty, Loading, Progress, day, inr } from '../ui';

export function Billing() {
  const { t, tl, lang } = useT();
  const { data, error, reload } = useLoad('/c/billing', { cache: true });
  if (!data) return <Loading error={error} onRetry={reload} />;
  const tone = (s: string) => (s === 'paid' ? 'good' : s === 'overdue' ? 'bad' : s === 'cancelled' ? '' : 'warn');
  return <div className="fade">
    <h1>{t('bill.title')}</h1>
    <div className="alert info">🔒 {tl(data.note)}</div>
    <Card title={`🧾 ${t('bill.invoices')}`}>
      {!data.invoices.length ? <Empty icon="🧾" text={t('bill.none')} /> : data.invoices.map((i: any) => <div key={i.id} className="doc" style={{ flexWrap: 'wrap' }}>
        <span className="ficon">INV</span>
        <span className="grow"><b>{i.number}</b> <span className={`badge ${tone(i.payment_status)}`}>{tl(labelOf(PAYMENT_STATUS, i.payment_status ?? 'cancelled'))}</span>
          <div className="muted small">{t('bill.due')}: {day(i.due_date)} · {t('bill.paid')}: {inr(i.paid)} / {inr(i.total)}</div>
          {i.status === 'issued' && <Progress percent={Math.min(100, Math.round((100 * i.paid) / i.total))} />}</span>
        <span style={{ textAlign: 'right' }}><div className="money">{inr(i.outstanding)}</div><div className="muted small">{t('bill.outstanding')}</div></span>
        <a className="btn" href={`/api/c/invoices/${i.id}/pdf?lang=${lang}`} target="_blank" rel="noreferrer">📄 PDF</a>
      </div>)}
    </Card>
    <Card title={`✅ ${t('bill.receipts')}`}>
      {!data.receipts.length ? <Empty icon="💳" text="—" /> : <ul className="list">{data.receipts.map((r: any) => <li key={r.id} className="item"><span className="grow"><b>{r.number}</b><span className="muted small">{day(r.paid_on)} · {r.method}{r.reference ? ` · ${r.reference}` : ''}</span></span><span className="money">{inr(r.amount)}</span></li>)}</ul>}
    </Card>
  </div>;
}
