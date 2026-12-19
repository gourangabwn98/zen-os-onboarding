/** Public checkout and payment result. Both work without signing in. The result always comes from the server, never from the address bar. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ORDER_STATUS, ORDER_TONE } from '../../../shared/payments';
import { labelOf } from '../../../shared/core';
import { api, useLoad, type ApiError } from '../api';
import { useT } from '../i18n';
import { Empty, ErrorBox, LangSwitch, Loading, inr, useAction, when } from '../ui';

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('');

function Frame({ children, signedIn }: { children: ReactNode; signedIn: boolean }) {
  const { tl } = useT();
  return <div className="public">
    <header className="top"><Link to="/buy" className="brand"><img src="/customer/icon.svg" alt="" width={34} height={34} /><div>eZentix<small>eZentix Labs LLP</small></div></Link>
      <div className="row"><Link className="btn ghost" to={signedIn ? '/billing' : '/'}>{signedIn ? tl(['My portal', 'আমার portal']) : tl(['Sign in', 'Sign in'])}</Link><LangSwitch /></div></header>
    <main>{children}</main>
  </div>;
}

export function Buy({ signedIn }: { signedIn: boolean }) {
  const { tl, lang } = useT();
  const [params] = useSearchParams();
  const { data, error: loadError, reload } = useLoad('/shop/products', { refreshOnShow: false });
  const [productId, setProductId] = useState<number | null>(Number(params.get('product')) || null);
  const [v, setV] = useState({ name: '', email: '', phone: '', business: '' });
  const [consent, setConsent] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { busy, error, run, setError } = useAction();
  /** One key per set of answers: pressing "Pay now" twice opens the same order, changing anything starts a new one. */
  const key = useRef(newKey());
  useEffect(() => { key.current = newKey(); }, [productId, v, consent, lang]);
  useEffect(() => { if (data?.buyer) setV((s) => ({ name: s.name || data.buyer.name || '', email: s.email || data.buyer.email || '', phone: s.phone || data.buyer.phone || '', business: s.business || data.buyer.business || '' })); }, [data?.buyer]);
  useEffect(() => { // back from PhonePe with the browser's Back button
    const back = (e: PageTransitionEvent) => { if (e.persisted) { key.current = newKey(); setLeaving(false); } };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  if (!data) return <Frame signedIn={signedIn}><Loading error={loadError} onRetry={reload} /></Frame>;
  const product = data.products.find((p: any) => p.id === productId) ?? (data.products.length === 1 ? data.products[0] : null);
  const fieldError = (k: string) => { const e = (error as ApiError | null)?.details?.[k]; return e === 'required' ? tl(['This is needed.', 'এটি দিতে হবে।']) : e === 'invalid' ? tl(['Not valid.', 'সঠিক নয়।']) : null; };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!product || leaving) return;
    run(async () => {
      try {
        const r = await api('/shop/orders', { ...v, product_id: product.id, expected_price: product.price, whatsapp_consent: consent, language: lang, idempotency_key: key.current });
        setLeaving(true);
        window.location.assign(r.redirect_url ?? `/customer/payment/${r.token}`); // same tab: PhonePe does not support opening in a new one
      } catch (err) {
        if ((err as ApiError).status) key.current = newKey(); // the server answered, so the next try is a new order
        if ((err as ApiError).status === 409) reload(); // the price changed: show the new one
        throw err;
      }
    });
  };
  const input = (k: keyof typeof v, label: [string, string], type: string, auto: string, required = true) => {
    const bad = fieldError(k);
    return <div className="field"><label htmlFor={`buy-${k}`}>{tl(label)}{required && <b className="req" aria-hidden> *</b>}</label>
      <input id={`buy-${k}`} name={k} type={type} inputMode={type === 'tel' ? 'tel' : undefined} autoComplete={auto} aria-invalid={!!bad} aria-describedby={bad ? `buy-${k}-e` : undefined} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
      {bad && <small className="err" id={`buy-${k}-e`}>{bad}</small>}</div>;
  };
  return <Frame signedIn={signedIn}><div className="fade">
    <div className="hero"><h1>{tl(['Choose, pay, and we get started', 'বেছে নিন, payment করুন, আমরা কাজ শুরু করি'])}</h1><p className="muted">{tl(['Pay securely with PhonePe: UPI, cards or net banking. All prices include GST.', 'PhonePe-এ নিরাপদে payment করুন: UPI, card বা net banking। সব দামে GST ধরা আছে।'])}</p></div>
    {!data.products.length ? <div className="card"><Empty icon="🛍️" text={tl(['Nothing is on sale right now. Please check back soon.', 'এখন কেনার মতো কিছু নেই। পরে আবার দেখুন।'])} />{data.support && <p className="center muted">{data.support}</p>}</div> : <>
      {!data.available && <div className="alert warn" role="status">{tl(['Online payment is not available right now. Please contact us to buy.', 'এখন online payment চালু নেই। কিনতে আমাদের সঙ্গে যোগাযোগ করুন।'])} {data.support}</div>}
      <form onSubmit={submit} noValidate className="checkout">
        <section className="card" aria-labelledby="pick"><h2 id="pick">1. {tl(['Choose a product or service', 'Product বা service বাছুন'])}</h2>
          <div role="radiogroup" aria-labelledby="pick" className="plans">{data.products.map((p: any) => <label key={p.id} className={`plan ${product?.id === p.id ? 'on' : ''}`}>
            <input type="radio" name="product" value={p.id} checked={product?.id === p.id} onChange={() => { setProductId(p.id); setError(null); }} />
            <span className="grow"><b>{tl(p.name)}</b>{tl(p.description) && <span className="muted small pre">{tl(p.description)}</span>}</span>
            <span className="plan-price"><span className="money">{inr(p.price)}</span><span className="muted small">{p.gst_rate ? tl([`incl. ${p.gst_rate}% GST`, `${p.gst_rate}% GST সহ`]) : tl(['no GST', 'GST নেই'])}</span></span>
          </label>)}</div>
        </section>
        <section className="card"><h2>2. {tl(['Your details', 'আপনার তথ্য'])}</h2>
          <div className="fields">
            {input('name', ['Full name', 'পুরো নাম'], 'text', 'name')}{input('email', ['Email', 'Email'], 'email', 'email')}
            {input('phone', ['WhatsApp number (India)', 'WhatsApp নম্বর (ভারত)'], 'tel', 'tel')}{input('business', ['Business name (optional)', 'ব্যবসার নাম (ঐচ্ছিক)'], 'text', 'organization', false)}
          </div>
          <label className="consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>{tl(['Send my order confirmation and updates on WhatsApp too.', 'Order-এর নিশ্চিতকরণ ও খবর WhatsApp-এও পাঠান।'])}</span></label>
        </section>
        <aside className="card paybox"><h2>3. {tl(['Pay', 'Payment'])}</h2>
          {product ? <dl className="sum"><div><dt>{tl(product.name)}</dt><dd className="money">{inr(product.taxable)}</dd></div><div><dt>GST{product.gst_rate ? ` (${product.gst_rate}%)` : ''}</dt><dd className="money">{inr(product.gst)}</dd></div><div className="total"><dt>{tl(['Total to pay', 'মোট দিতে হবে'])}</dt><dd className="money">{inr(product.price)}</dd></div></dl>
            : <p className="muted">{tl(['Choose a product or service first.', 'আগে product বা service বাছুন।'])}</p>}
          <ErrorBox error={error} />
          <button type="submit" className="primary big block" data-testid="pay-now" disabled={!product || !data.available || busy || leaving}>{busy || leaving ? tl(['Opening PhonePe…', 'PhonePe খুলছে…']) : product ? tl([`Pay ${inr(product.price)}`, `${inr(product.price)} দিন`]) : tl(['Pay now', 'Payment করুন'])}</button>
          <p className="muted small center">🔒 {tl(['You pay on PhonePe’s own page. We never see your card, PIN or OTP.', 'Payment হয় PhonePe-এর নিজের page-এ। আপনার card, PIN বা OTP আমরা দেখি না।'])}</p>
        </aside>
      </form></>}
  </div></Frame>;
}

type L2 = [string, string];
const HEAD: Record<string, { icon: string; tone: string; title: L2; text: L2 }> = {
  paid: { icon: '✓', tone: 'good', title: ['Congratulations! Your payment was successful', 'অভিনন্দন! আপনার payment সফল হয়েছে'], text: ['Thank you for choosing eZentix Labs LLP. Our team will contact you about the next step.', 'eZentix Labs LLP বেছে নেওয়ার জন্য ধন্যবাদ। পরের ধাপ নিয়ে আমাদের দল যোগাযোগ করবে।'] },
  pending: { icon: '…', tone: 'warn', title: ['We are confirming your payment', 'আপনার payment যাচাই হচ্ছে'], text: ['This page updates by itself. If money has already left your account, please do not pay again.', 'এই page নিজে থেকেই বদলাবে। Account থেকে টাকা কেটে থাকলে আবার payment করবেন না।'] },
  failed: { icon: '✕', tone: 'bad', title: ['The payment did not go through', 'Payment হয়নি'], text: ['Your order is not confirmed. If any money was taken, PhonePe returns it automatically.', 'আপনার order নিশ্চিত হয়নি। টাকা কাটা গেলে PhonePe নিজে থেকেই ফেরত দেয়।'] },
  expired: { icon: '⏱', tone: 'warn', title: ['The payment was not completed', 'Payment সম্পূর্ণ হয়নি'], text: ['The payment page was closed or timed out. If money was taken, we will still confirm your order when PhonePe tells us.', 'Payment page বন্ধ হয়েছে বা সময় শেষ। টাকা কেটে থাকলে PhonePe জানালেই আমরা order নিশ্চিত করব।'] },
  review: { icon: '!', tone: 'warn', title: ['Our team is checking this payment', 'আমাদের দল payment-টি দেখছে'], text: ['Please do not pay again. We will contact you soon.', 'আবার payment করবেন না। আমরা শিগগিরই যোগাযোগ করব।'] },
  refunded: { icon: '↩', tone: 'warn', title: ['This payment was refunded', 'এই payment ফেরত দেওয়া হয়েছে'], text: ['The money goes back to the account you paid from.', 'যে account থেকে দিয়েছিলেন, টাকা সেখানেই ফেরত যাবে।'] },
  partially_refunded: { icon: '↩', tone: 'good', title: ['Part of this payment was refunded', 'এই payment-এর কিছু টাকা ফেরত দেওয়া হয়েছে'], text: ['The money goes back to the account you paid from.', 'যে account থেকে দিয়েছিলেন, টাকা সেখানেই ফেরত যাবে।'] },
};
const SENT: Record<string, L2> = { queued: ['Being sent…', 'পাঠানো হচ্ছে…'], sent: ['Sent', 'পাঠানো হয়েছে'], delivered: ['Delivered', 'পৌঁছেছে'], read: ['Read', 'পড়া হয়েছে'], not_sent: ['Not sent', 'পাঠানো হয়নি'] };

export function PaymentResult({ signedIn }: { signedIn: boolean }) {
  const { tl } = useT();
  const token = useParams().token ?? '';
  const [o, setO] = useState<any>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [round, setRound] = useState(0);
  const [checking, setChecking] = useState(false);
  const load = () => { setChecking(true); return api(`/shop/orders/${encodeURIComponent(token)}`).then((x) => { setO(x); setError(null); }, (e) => setError(e)).finally(() => { setChecking(false); setRound((r) => r + 1); }); };
  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!round || error?.status === 404) return;
    const waiting = !o || o.status === 'pending', sending = o?.notifications && Object.values(o.notifications).includes('queued');
    // Often at first, then slower, then only when asked. The server keeps checking with PhonePe even when this page is closed.
    const delay = waiting ? (round < 20 ? 3500 : round < 60 ? 10_000 : 0) : sending && round < 40 ? 4000 : 0;
    if (!delay) return;
    const timer = setTimeout(load, delay);
    return () => clearTimeout(timer);
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return <Frame signedIn={signedIn}><div className="card">{error ? <><ErrorBox error={error} onRetry={error.status === 404 ? undefined : load} /><Link className="btn" to="/buy">{tl(['Go to the shop', 'Shop-এ যান'])}</Link></> : <Loading />}</div></Frame>;
  const s = HEAD[o.status] ?? HEAD.pending;
  const retry = o.status === 'failed' || o.status === 'expired';
  const rows: [string, ReactNode][] = [
    [tl(['Product / service', 'Product / service']), tl(o.title)], [tl(['Order ID', 'Order ID']), o.number], [tl(['Amount', 'টাকা']), <span className="money">{inr(o.amount)}</span>],
    ...(o.gst_rate ? [[tl([`GST included (${o.gst_rate}%)`, `GST ধরা আছে (${o.gst_rate}%)`]), inr(o.gst_amount)] as [string, ReactNode]] : []), ...(o.refunded ? [[tl(['Refunded', 'ফেরত']), inr(o.refunded)] as [string, ReactNode]] : []),
    [tl(['Payment status', 'Payment-এর অবস্থা']), <span className={`badge ${ORDER_TONE[o.status] ?? ''}`} data-testid="order-status">{tl(labelOf(ORDER_STATUS, o.status))}</span>],
    ...(o.transaction_id ? [[tl(['Transaction ID', 'Transaction ID']), o.transaction_id], [tl(['Paid on', 'Payment-এর সময়']), when(o.paid_at)]] as [string, ReactNode][] : []),
  ];
  return <Frame signedIn={signedIn}><div className="fade result">
    {o.sandbox && <div className="alert warn">{tl(['TEST payment: no real money was used.', 'TEST payment: আসল টাকা লাগেনি।'])}</div>}
    <section className="card center" aria-live="polite">
      <div className={`mark ${s.tone} ${o.status === 'pending' ? 'spin' : ''}`} aria-hidden>{s.icon}</div>
      <h1>{tl(s.title)}</h1><p className="muted">{tl(s.text)}</p>
      <dl className="sum">{rows.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>
      {o.notifications && <div className="sent-row">{([['email', '✉️', 'Email'], ['whatsapp', '💬', 'WhatsApp']] as const).map(([c, icon, label]) => <div key={c} data-testid={`sent-${c}`}><span aria-hidden>{icon}</span><b>{label}</b><span className={`badge ${o.notifications[c] === 'not_sent' ? '' : o.notifications[c] === 'queued' ? 'warn' : 'good'}`}>{tl(SENT[o.notifications[c]])}</span></div>)}</div>}
      <ErrorBox error={error} />
      <div className="cta">
        {o.resume_url && <a className="btn primary" href={o.resume_url}>{tl(['Continue to payment', 'Payment-এ ফিরুন'])}</a>}
        {o.status === 'pending' && <button type="button" disabled={checking} onClick={load}>{tl(['Check again', 'আবার দেখুন'])}</button>}
        {retry && <Link className="btn primary" to={o.kind === 'invoice' ? '/billing' : `/buy?product=${o.product_id}`}>{tl(['Try again', 'আবার চেষ্টা করুন'])}</Link>}
        {o.status === 'paid' && <button type="button" onClick={() => window.print()}>🖨️ {tl(['Print', 'Print'])}</button>}
        {signedIn && <Link className="btn" to="/billing">{tl(['Go to Billing', 'Billing-এ যান'])}</Link>}
      </div>
    </section>
  </div></Frame>;
}
