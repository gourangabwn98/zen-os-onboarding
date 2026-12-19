/** Online payments: transactions, refunds, analytics, products and prices. Nothing here can mark an order paid by hand. */
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge, Btn, Card, Facts, Loading, Page, Table, Tabs, ActionForm, api, field, money, useLoad, useMe, useT, when, type UiField } from '../ui';
import { DELIVERY_STATUS } from '../../../shared/comms';
import { ORDER_STATUS, ORDER_TONE, PAID_STATES, PRODUCT_KIND, REFUND_STATUS } from '../../../shared/payments';

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('');
const MSG_TONE: Record<string, string> = { sent: 'good', delivered: 'good', read: 'good', failed: 'bad', skipped: '' };
const Msg = ({ status }: { status?: string }) => <Badge value={status} options={DELIVERY_STATUS as any} tone={MSG_TONE[status ?? ''] ?? 'warn'} />;
const OrderBadge = ({ status }: { status: string }) => <Badge value={status} options={ORDER_STATUS} tone={ORDER_TONE[status] ?? ''} />;

export function Payments() {
  const t = useT();
  const { can } = useMe();
  const see = can('payments.view', 'payments.manage');
  const [tab, setTab] = useState(see ? 'orders' : 'products');
  const tabs: [string, string][] = [...(see ? [['orders', t('Transactions', 'লেনদেন')], ['analytics', t('Analytics', 'বিশ্লেষণ')]] as [string, string][] : []), ['products', t('Products & prices', 'Product ও দাম')], ...(see ? [['settings', t('Settings', 'Setting')]] as [string, string][] : [])];
  return <Page title={t('Online payments', 'Online payment')} sub={t('An order is paid only when PhonePe itself confirms it to our server.', 'PhonePe নিজে আমাদের server-কে নিশ্চিত করলেই order পরিশোধিত হয়।')}>
    <Tabs active={tab} onChange={setTab} tabs={tabs} />
    {tab === 'orders' ? <Transactions /> : tab === 'analytics' ? <Analytics /> : tab === 'products' ? <Products /> : <PaymentSettings />}
  </Page>;
}

function Transactions() {
  const t = useT();
  const [f, setF] = useState({ search: '', status: '', kind: '', from: '', to: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { const timer = setTimeout(() => { setF((s) => (s.search === search.trim() ? s : { ...s, search: search.trim() })); }, 350); return () => clearTimeout(timer); }, [search]);
  useEffect(() => { setPage(1); }, [f]);
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, error } = useLoad(`/payments/orders?page=${page}&${query}`, { keepPrevious: true });
  const pick = (k: 'status' | 'kind', label: string, options: [string, string][]) => <select aria-label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">{label}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  return <Card actions={<div className="actions"><a className="button" href={`/api/payments/export?format=xlsx&${query}`}>⬇ Excel</a><a className="button" href={`/api/payments/export?format=csv&${query}`}>⬇ CSV</a></div>}>
    <div className="grid" role="search">
      <input type="search" data-testid="order-search" aria-label={t('Search', 'খুঁজুন')} placeholder={t('Name, email, phone, order or transaction ID', 'নাম, email, phone, order বা transaction ID')} value={search} onChange={(e) => setSearch(e.target.value)} />
      {pick('status', t('All statuses', 'সব অবস্থা'), ORDER_STATUS.map(([k, l]) => [k, t(l)]))}
      {pick('kind', t('All types', 'সব ধরন'), [['product', t('Products & services', 'Product ও service')], ['invoice', t('Invoices', 'Invoice')]])}
      <input type="date" aria-label={t('From', 'থেকে')} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><input type="date" aria-label={t('To', 'পর্যন্ত')} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
    </div>
    {!data ? <Loading error={error} /> : <>
      <Table rows={data.rows} to={(o: any) => `/payments/${o.id}`} empty={t('No transactions found.', 'কোনো লেনদেন পাওয়া যায়নি।')} columns={[
        { head: t('Order', 'Order'), cell: (o: any) => o.number }, { head: t('When', 'কখন'), cell: (o: any) => when(o.created_at) },
        { head: t('Customer', 'গ্রাহক'), cell: (o: any) => <>{o.buyer.name}<div className="muted">{o.buyer.email}</div></> }, { head: t('For', 'কীসের'), cell: (o: any) => o.title },
        { head: t('Amount', 'টাকা'), num: true, cell: (o: any) => money(o.amount) }, { head: t('Status', 'অবস্থা'), cell: (o: any) => <OrderBadge status={o.status} /> },
        { head: 'Transaction ID', cell: (o: any) => o.transaction_id ?? '—' }, { head: 'Email', cell: (o: any) => <Msg status={o.messages.email} /> }, { head: 'WhatsApp', cell: (o: any) => <Msg status={o.messages.whatsapp} /> },
      ]} />
      <div className="actions"><button type="button" aria-label={t('Previous page', 'আগের page')} disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button><span>{page} / {Math.max(1, Math.ceil(data.total / data.pageSize))} · {data.total}</span><button type="button" aria-label={t('Next page', 'পরের page')} disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>→</button></div>
    </>}
  </Card>;
}

export function Payment() {
  const t = useT();
  const { can } = useMe();
  const { data: o, error, reload } = useLoad(`/payments/orders/${useParams().id}`);
  const key = useRef(newKey());
  const [note, setNote] = useState('');
  if (!o) return <Loading error={error} />;
  const left = (o.amount_paise - o.refund_reserved_paise) / 100;
  return <Page title={<>{o.number} <OrderBadge status={o.status} /></>} sub={o.title} actions={<Btn onClick={async () => { const r = await api(`/payments/orders/${o.id}/check`, {}); setNote(r.error ? t(`PhonePe could not be asked: ${r.error}`, `PhonePe-কে জিজ্ঞেস করা যায়নি: ${r.error}`) : t('Checked with PhonePe just now.', 'এইমাত্র PhonePe-এ দেখা হয়েছে।')); reload(); }}>{t('Check with PhonePe', 'PhonePe-এ দেখুন')}</Btn>}>
    {note && <div className="alert info" role="status">{note}</div>}
    {o.env !== 'production' && <div className="alert warn">{t('Sandbox order: no real money.', 'Sandbox order: আসল টাকা নয়।')}</div>}
    {o.status === 'review' && <div className="alert bad">{o.error}. {t('Compare this order with the PhonePe dashboard.', 'PhonePe dashboard-এর সঙ্গে মিলিয়ে দেখুন।')}</div>}
    {o.flag === 'overpaid' && <div className="alert warn">{t('This invoice received more than its total. Check it and refund the extra amount if needed.', 'এই invoice-এ মোটের বেশি টাকা এসেছে। দেখে দরকার হলে বাড়তি টাকা ফেরত দিন।')}</div>}
    {o.matches.length > 0 && <div className="alert warn">{t('An existing customer has the same email or phone. Nothing was linked automatically:', 'একই email বা phone-এর গ্রাহক আগে থেকেই আছেন। নিজে থেকে কিছু যুক্ত করা হয়নি:')} {o.matches.map((m: any) => <Link key={m.id} to={`/customers/${m.id}`}>{m.restaurant_name} </Link>)}</div>}
    <div className="cols">
      <Card title={t('Payment', 'Payment')}><Facts items={[[t('Amount', 'টাকা'), money(o.amount)], [t('Taxable', 'করযোগ্য'), money(o.taxable_amount)], [`GST${o.gst_rate ? ` ${o.gst_rate}%` : ''}`, money(o.gst_amount)], [t('Refunded', 'ফেরত'), money(o.refunded_paise / 100)], ['Transaction ID', o.transaction_id], ['PhonePe order ID', o.phonepe_order_id], ['Merchant order ID', o.merchant_order_id], [t('Method', 'মাধ্যম'), o.payment_method], [t('Started', 'শুরু'), when(o.created_at)], [t('Paid', 'পরিশোধ'), when(o.paid_at)], [t('Last check', 'শেষ দেখা'), when(o.last_checked_at)], [t('Problem', 'সমস্যা'), o.error ?? o.check_error]]} /></Card>
      <Card title={t('Buyer', 'ক্রেতা')} actions={o.customer_id && <Link className="button" to={`/customers/${o.customer_id}`}>{t('Customer record', 'গ্রাহকের তথ্য')}</Link>}><Facts items={[[t('Name', 'নাম'), o.buyer.name], [t('Business', 'ব্যবসা'), o.buyer.business], ['Email', o.buyer.email], ['WhatsApp', o.buyer.phone], [t('WhatsApp consent', 'WhatsApp সম্মতি'), o.whatsapp_consent ? t('Yes', 'হ্যাঁ') : t('No', 'না')], [t('Language', 'ভাষা'), o.language === 'bn' ? 'বাংলা' : 'English']]} /></Card>
    </div>
    <Card title={t('Confirmation messages', 'নিশ্চিতকরণ message')}><Table rows={o.messages} empty={t('None. Messages are created only after a verified payment.', 'নেই। যাচাই করা payment-এর পরেই message তৈরি হয়।')} columns={[{ head: t('Channel', 'মাধ্যম'), cell: (m: any) => `${m.channel} · ${m.to || '—'}` }, { head: t('Status', 'অবস্থা'), cell: (m: any) => <><Msg status={m.status} /><div className="muted">{m.reason || m.last_error}</div></> }, { head: t('Sent', 'পাঠানো'), cell: (m: any) => when(m.sent_at) }, { head: t('Delivered', 'পৌঁছেছে'), cell: (m: any) => when(m.delivered_at) }, { head: t('Read', 'পড়েছেন'), cell: (m: any) => when(m.read_at) }]} /></Card>
    <Card title={t('Refunds', 'ফেরত')}>
      {can('payments.manage') && PAID_STATES.includes(o.status) && left > 0 && <ActionForm label={t('Refund', 'টাকা ফেরত')} kind="danger" name="refund" note={t(`Real money goes back to the buyer and this cannot be undone. Up to ${money(left)} can be refunded.`, `আসল টাকা ক্রেতার কাছে ফেরত যাবে, আর বদলানো যাবে না। সর্বোচ্চ ${money(left)} ফেরত দেওয়া যাবে।`)}
        fields={[field('amount', 'Amount (₹)', 'টাকা (₹)', 'number', { required: true }), field('reason', 'Reason', 'কারণ', 'text', { required: true })]} initial={{ amount: left }}
        submit={async (v) => { await api(`/payments/orders/${o.id}/refund`, { ...v, amount: Number(v.amount), idempotency_key: `${key.current}-${Math.round(Number(v.amount) * 100)}` }); key.current = newKey(); reload(); }} />}
      <Table rows={o.refunds} empty={t('No refunds.', 'কোনো ফেরত নেই।')} columns={[{ head: t('When', 'কখন'), cell: (r: any) => when(r.created_at) }, { head: t('Amount', 'টাকা'), num: true, cell: (r: any) => money(r.amount) }, { head: t('Status', 'অবস্থা'), cell: (r: any) => <><Badge value={r.state} options={REFUND_STATUS} /><div className="muted">{r.error}</div></> }, { head: t('Reason', 'কারণ'), cell: (r: any) => r.reason }, { head: t('By', 'কে'), cell: (r: any) => r.created_by_name }, { head: 'Refund ID', cell: (r: any) => r.refund_id ?? r.merchant_refund_id }]} />
    </Card>
    <div className="cols">
      <Card title={t('Payment attempts', 'Payment-এর চেষ্টা')}><Table rows={o.attempts ?? []} columns={[{ head: 'Transaction ID', cell: (a: any) => a.transaction_id ?? '—' }, { head: t('Method', 'মাধ্যম'), cell: (a: any) => a.method ?? '—' }, { head: t('Result', 'ফল'), cell: (a: any) => <>{a.state}<div className="muted">{a.error}</div></> }, { head: t('When', 'কখন'), cell: (a: any) => when(a.at) }]} /></Card>
      <Card title={t('PhonePe webhooks', 'PhonePe webhook')}><Table rows={o.webhooks} columns={[{ head: t('Event', 'ঘটনা'), cell: (w: any) => w.event }, { head: t('When', 'কখন'), cell: (w: any) => when(w.received_at) }, { head: t('Deliveries', 'কতবার'), num: true, cell: (w: any) => w.deliveries }]} /></Card>
    </div>
  </Page>;
}

const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** Money received per day: one series, one colour, a tooltip per day and the same numbers as a table. */
function DailyChart({ rows, days }: { rows: { day: string; amount: number; paid: number; orders: number }[]; days: number }) {
  const t = useT();
  const [hover, setHover] = useState<number | null>(null);
  const all = Array.from({ length: days }, (_, i) => { const key = new Date(Date.now() - (days - 1 - i) * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); return rows.find((r) => r.day === key) ?? { day: key, amount: 0, paid: 0, orders: 0 }; });
  const max = Math.max(...all.map((d) => d.amount));
  if (!max) return <p className="empty">{t('No money received in this period.', 'এই সময়ে কোনো টাকা আসেনি।')}</p>;
  const h = hover === null ? null : all[hover];
  return <figure className="daychart">
    <div className="dc-max">{money(max)}</div>
    <div className="dc-plot" role="img" aria-label={t('Money received per day. The table below has the same numbers.', 'প্রতিদিন পাওয়া টাকা। নিচের table-এ একই সংখ্যা আছে।')} onMouseLeave={() => setHover(null)}>
      {all.map((d, i) => <div key={d.day} className={hover === i ? 'on' : ''} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>{d.amount > 0 && <i style={{ height: `${Math.max(1.5, (d.amount / max) * 100)}%` }} />}</div>)}
      {h && <div className="dc-tip" style={{ left: `${Math.min(85, Math.max(15, ((hover! + 0.5) / all.length) * 100))}%` }}><b>{money(h.amount)}</b><span>{dayLabel(h.day)} · {t(`${h.paid} paid of ${h.orders}`, `${h.orders}টির মধ্যে ${h.paid}টি পরিশোধিত`)}</span></div>}
    </div>
    <div className="dc-axis"><span>{dayLabel(all[0].day)}</span><span>{dayLabel(all[all.length - 1].day)}</span></div>
    <details><summary>{t('Show as table', 'Table হিসেবে দেখুন')}</summary><Table rows={rows} columns={[{ head: t('Day', 'দিন'), cell: (d) => dayLabel(d.day) }, { head: t('Orders', 'Order'), num: true, cell: (d) => d.orders }, { head: t('Paid', 'পরিশোধিত'), num: true, cell: (d) => d.paid }, { head: t('Received', 'পাওয়া টাকা'), num: true, cell: (d) => money(d.amount) }]} /></details>
  </figure>;
}

function Analytics() {
  const t = useT();
  const [days, setDays] = useState(30);
  const { data: a, error } = useLoad(`/payments/analytics?days=${days}`, { keepPrevious: true });
  const tile = (value: string | number, label: string) => <div className="stat" key={label}><b>{value}</b><span>{label}</span></div>;
  const pct = (n: number | null) => (n === null ? '—' : `${n}%`);
  return <>
    <div className="seg" role="group" aria-label={t('Period', 'সময়')} style={{ marginBottom: 14 }}>{[7, 30, 90, 365].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d === 365 ? t('1 year', '১ বছর') : t(`${d} days`, `${d} দিন`)}</button>)}</div>
    {!a ? <Loading error={error} /> : <>
      {a.environment !== 'production' && <div className="alert warn">{t('These are sandbox (test) payments.', 'এগুলো sandbox (test) payment।')}</div>}
      <div className="stats">{tile(money(a.collected), t('Received', 'পাওয়া টাকা'))}{tile(money(a.refunded), t('Refunded', 'ফেরত'))}{tile(money(a.net), t('Net', 'নিট'))}{tile(a.transactions, t('All transactions', 'মোট লেনদেন'))}{tile(a.successful, t('Successful', 'সফল'))}{tile(a.failed, t('Failed', 'ব্যর্থ'))}{tile(a.pending, t('Pending', 'অপেক্ষায়'))}{tile(a.not_completed, t('Not completed', 'সম্পূর্ণ হয়নি'))}{tile(pct(a.success_rate), t('Success rate (paid ÷ paid + failed)', 'সফলতার হার (সফল ÷ সফল + ব্যর্থ)'))}{a.review > 0 && tile(a.review, t('Needs review', 'যাচাই দরকার'))}</div>
      <Card title={t('Money received per day', 'প্রতিদিন পাওয়া টাকা')}><DailyChart rows={a.by_day} days={a.days} /></Card>
      <div className="cols">
        <Card title={t('What was bought', 'কী কেনা হয়েছে')}><Table rows={a.by_product} columns={[{ head: t('Product / service', 'Product / service'), cell: (p: any) => p.title }, { head: t('Paid', 'পরিশোধিত'), num: true, cell: (p: any) => p.n }, { head: t('Received', 'পাওয়া টাকা'), num: true, cell: (p: any) => money(p.amount) }]} /></Card>
        <Card title={t('How people paid', 'কীভাবে দিয়েছেন')}><Table rows={a.by_method} columns={[{ head: t('Method', 'মাধ্যম'), cell: (p: any) => p.method }, { head: t('Paid', 'পরিশোধিত'), num: true, cell: (p: any) => p.n }, { head: t('Received', 'পাওয়া টাকা'), num: true, cell: (p: any) => money(p.amount) }]} /></Card>
      </div>
      <Card title={t('Email and WhatsApp in this period', 'এই সময়ের email ও WhatsApp')}>
        <Table rows={[{ id: 'Email', ...a.email }, { id: 'WhatsApp', ...a.whatsapp }]} columns={[{ head: t('Channel', 'মাধ্যম'), cell: (c: any) => c.id }, { head: t('Sent', 'পাঠানো'), num: true, cell: (c: any) => c.sent }, { head: t('Delivered', 'পৌঁছেছে'), num: true, cell: (c: any) => c.delivered ?? '—' }, { head: t('Read', 'পড়েছেন'), num: true, cell: (c: any) => c.read ?? '—' }, { head: t('Failed', 'ব্যর্থ'), num: true, cell: (c: any) => c.failed }, { head: t('Waiting', 'অপেক্ষায়'), num: true, cell: (c: any) => c.waiting }, { head: t('Delivery rate', 'পৌঁছানোর হার'), num: true, cell: (c: any) => pct(c.delivery_rate) }]} />
        <p className="muted">{t('Email servers confirm only that they accepted a message, so email delivery is not shown.', 'Email server শুধু গ্রহণের কথা জানায়, তাই email পৌঁছানোর হার দেখানো হয় না।')}</p>
      </Card>
    </>}
  </>;
}

const PRODUCT_FIELDS: UiField[] = [field('name_en', 'Name (English)', 'নাম (English)', 'text', { required: true }), field('name_bn', 'Name (Bengali)', 'নাম (বাংলা)'), field('kind', 'Type', 'ধরন', 'select', { options: PRODUCT_KIND, required: true }),
  field('price', 'Price including GST (₹)', 'GST সহ দাম (₹)', 'number', { required: true }), field('gst_rate', 'GST rate (%)', 'GST হার (%)', 'number', { required: true }), field('hsn', 'HSN / SAC code', 'HSN / SAC code'),
  field('description_en', 'Description (English)', 'বিবরণ (English)', 'textarea'), field('description_bn', 'Description (Bengali)', 'বিবরণ (বাংলা)', 'textarea')];
const clean = (v: any) => ({ ...v, price: Number(v.price), gst_rate: Number(v.gst_rate || 0) });
function Products() {
  const t = useT();
  const { can } = useMe();
  const edit = can('products.manage');
  const { data, error, reload } = useLoad<any[]>('/products');
  if (!data) return <Loading error={error} />;
  return <Card actions={<a className="button" href="/customer/buy" target="_blank" rel="noreferrer">{t('Open public checkout', 'Public checkout খুলুন')} ↗</a>}>
    {edit && <div className="actions"><ActionForm label={t('Add product or service', 'Product বা service যোগ করুন')} kind="primary" name="product" fields={PRODUCT_FIELDS} initial={{ kind: 'service', gst_rate: 18 }} note={t('Ask your accountant for the right GST rate. A new product is on sale immediately.', 'সঠিক GST হার হিসাবরক্ষকের কাছে জেনে নিন। নতুন product সঙ্গে সঙ্গেই বিক্রিতে আসে।')} submit={async (v) => { await api('/products', clean(v)); reload(); }} /></div>}
    <Table rows={data} empty={t('No products yet. Add one to open the shop.', 'এখনো product নেই। Shop চালু করতে একটি যোগ করুন।')} columns={[
      { head: t('Product / service', 'Product / service'), cell: (p: any) => <><b>{p.name_en}</b>{p.name_bn && <div className="muted">{p.name_bn}</div>}</> },
      { head: t('Price', 'দাম'), num: true, cell: (p: any) => <>{money(p.price)}<div className="muted">{t(`${money(p.taxable)} + GST ${money(p.gst)} (${p.gst_rate}%)`, `${money(p.taxable)} + GST ${money(p.gst)} (${p.gst_rate}%)`)}</div></> },
      { head: t('Sold', 'বিক্রি'), num: true, cell: (p: any) => p.sold }, { head: t('Status', 'অবস্থা'), cell: (p: any) => <Badge value={p.active ? t('On sale', 'বিক্রিতে') : t('Off', 'বন্ধ')} tone={p.active ? 'good' : ''} /> },
      ...(edit ? [{ head: '', cell: (p: any) => <div className="actions">
        <ActionForm label={t('Edit', 'বদলান')} name={`product-${p.id}`} fields={PRODUCT_FIELDS} initial={Object.fromEntries(PRODUCT_FIELDS.map((f) => [f.key, p[f.key] ?? '']))} submit={async (v) => { await api(`/products/${p.id}`, clean(v), 'PUT'); reload(); }} />
        <Btn onClick={async () => { await api(`/products/${p.id}/active`, { active: !p.active }); reload(); }}>{p.active ? t('Take off sale', 'বিক্রি বন্ধ') : t('Put on sale', 'বিক্রি চালু')}</Btn>
        <Btn kind="danger" onClick={async () => { if (!window.confirm(t(`Delete “${p.name_en}”? Past orders keep their details.`, `“${p.name_en}” মুছবেন? আগের order-এর তথ্য থাকবে।`))) return; await api(`/products/${p.id}`, undefined, 'DELETE'); reload(); }}>{t('Delete', 'মুছুন')}</Btn>
      </div> }] : []),
    ]} />
  </Card>;
}

export function Switch({ name, on, label, sub, disabled, onChange }: { name: string; on: boolean; label: string; sub: string; disabled?: boolean; onChange(v: boolean): Promise<unknown> }) {
  const t = useT();
  return <div className="switch"><div><b>{label}</b><div className="muted">{sub}</div></div><div className="actions" data-testid={`switch-${name}`}><Badge value={on ? t('On', 'চালু') : t('Off', 'বন্ধ')} tone={on ? 'good' : 'bad'} />{!disabled && <Btn onClick={() => onChange(!on)}>{on ? t('Turn off', 'বন্ধ করুন') : t('Turn on', 'চালু করুন')}</Btn>}</div></div>;
}
function PaymentSettings() {
  const t = useT();
  const { can } = useMe();
  const { data: s, error, reload } = useLoad('/payments/settings');
  if (!s) return <Loading error={error} />;
  return <Card title={t('Payment settings', 'Payment setting')}>
    <div className={`alert ${s.problem ? 'warn' : 'good'}`} role="status">{s.problem ? `${t('Checkout is closed', 'Checkout বন্ধ')}: ${s.problem}` : t('Checkout is open.', 'Checkout খোলা।')}</div>
    <Switch name="payments" on={s.payments_enabled} disabled={!can('payments.manage')} label={t('Online payments', 'Online payment')} sub={t('Turning this off stops new checkouts. Payments already started are still confirmed.', 'বন্ধ করলে নতুন checkout হবে না। শুরু হওয়া payment তবুও নিশ্চিত হবে।')} onChange={async (v) => { await api('/payments/settings', { payments_enabled: v }, 'PUT'); reload(); }} />
    <Facts items={[[t('Environment', 'Environment'), s.environment === 'production' ? t('Live (real money)', 'Live (আসল টাকা)') : t('Sandbox (test)', 'Sandbox (test)')], [t('Credentials', 'Credential'), t('Set on the server only, never shown here', 'শুধু server-এ রাখা, এখানে দেখানো হয় না')]]} />
    {can('comms.manage') && <p><Link to="/communication">{t('Connection tests and message settings are in the Communication Center', 'সংযোগ test ও message setting যোগাযোগ কেন্দ্রে')} →</Link></p>}
  </Card>;
}
