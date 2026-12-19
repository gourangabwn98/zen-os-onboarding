import { Link } from 'react-router-dom';
import { PAYMENT_STATUS, labelOf } from '../../../shared/core';
import { ORDER_STATUS, ORDER_TONE } from '../../../shared/payments';
import { api, useLoad } from '../api';
import { useT } from '../i18n';
import { Card, Empty, ErrorBox, Loading, Progress, day, inr, useAction } from '../ui';

function PayInvoice({ id }: { id: number }) {
  const { tl } = useT();
  const { busy, error, run } = useAction();
  return <><button type="button" className="primary" data-testid={`pay-invoice-${id}`} disabled={busy} onClick={() => run(async () => { const r = await api(`/c/invoices/${id}/pay`, {}); window.location.assign(r.redirect_url ?? `/customer/payment/${r.token}`); })}>{busy ? tl(['Opening…', 'খুলছে…']) : tl(['Pay now', 'Payment করুন'])}</button><ErrorBox error={error} /></>;
}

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
        {data.online && i.status === 'issued' && i.outstanding > 0 && <PayInvoice id={i.id} />}
      </div>)}
    </Card>
    <Card title={`🛍️ ${tl(['Online purchases', 'Online কেনাকাটা'])}`} actions={data.online && <Link className="btn" to="/buy">{t('shop.open')}</Link>}>
      {!data.orders.length ? <Empty icon="🛍️" text={tl(['No online purchases yet.', 'এখনো online কেনাকাটা নেই।'])} /> : <ul className="list">{data.orders.map((o: any) => <li key={o.id} className="item"><span className="grow"><b>{tl([o.title, o.title_bn || o.title])}</b><span className="muted small">{o.number} · {day(o.paid_at)} · {o.transaction_id}</span></span><span className={`badge ${ORDER_TONE[o.status] ?? ''}`}>{tl(labelOf(ORDER_STATUS, o.status))}</span><span className="money">{inr(o.amount)}</span></li>)}</ul>}
    </Card>
    <Card title={`✅ ${t('bill.receipts')}`}>
      {!data.receipts.length ? <Empty icon="💳" text="—" /> : <ul className="list">{data.receipts.map((r: any) => <li key={r.id} className="item"><span className="grow"><b>{r.amount < 0 ? tl([`Refund · ${r.number}`, `ফেরত · ${r.number}`]) : r.number}</b><span className="muted small">{day(r.paid_on)} · {r.method}{r.reference ? ` · ${r.reference}` : ''}</span></span><span className="money">{inr(r.amount)}</span></li>)}</ul>}
    </Card>
  </div>;
}
