/** CRD, quotation and invoice screens. */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ActionForm, Badge, Btn, Card, ErrorBox, Facts, Loading, Page, Table, api, day, field, money, useAction, useLoad, useMe, useT, when, type UiField } from '../ui';
import { AGREEMENT_STATUS, APPROVAL_TYPES, CONFIRM_METHOD, CRD_STATUS, INVOICE_STATUS, PAYMENT_STATUS, PAY_METHOD, QUOTE_ITEM_KIND, QUOTE_STATUS, labelOf, totals } from '../../../shared/core';

function PdfLinks({ path }: { path: string }) {
  return <><a className="button" href={`/api${path}?lang=en`}>⬇ PDF (EN)</a><a className="button" href={`/api${path}?lang=bn`}>⬇ PDF (বাংলা)</a></>;
}
function ApprovalTrail({ rows }: { rows: any[] }) {
  const t = useT();
  if (!rows.length) return null;
  return <Card title={t('Approval record', 'অনুমোদনের record')}><Table rows={rows} columns={[
    { head: t('Approval', 'অনুমোদন'), cell: (a) => t(labelOf(APPROVAL_TYPES, a.type)) }, { head: t('Decision', 'সিদ্ধান্ত'), cell: (a) => <Badge value={a.decision} tone={a.decision === 'approved' ? 'good' : a.decision === 'rejected' ? 'bad' : 'warn'} /> },
    { head: t('By', 'কে'), cell: (a) => (a.decided_by_name ? `${a.decided_by_name} · ${when(a.decided_at)}` : <Link to="/approvals">{t('Waiting', 'অপেক্ষায়')}</Link>) }, { head: t('Comments', 'মন্তব্য'), cell: (a) => a.comments },
  ]} /></Card>;
}
const CRD_TEXT: [string, string, string][] = [['background', 'Business background', 'ব্যবসার পটভূমি'], ['workflow', 'Current workflow', 'এখনকার কাজের ধারা'], ['problems', 'Business problems', 'ব্যবসায়িক সমস্যা'], ['solution', 'Proposed solution', 'প্রস্তাবিত সমাধান'], ['non_functional', 'Non-functional requirements', 'Non-functional চাহিদা'], ['integrations', 'Integrations', 'Integration'], ['migration', 'Data migration', 'Data migration'], ['exclusions', 'Exclusions', 'যা অন্তর্ভুক্ত নয়'], ['dependencies', 'Dependencies', 'নির্ভরশীলতা'], ['assumptions', 'Assumptions', 'ধরে নেওয়া বিষয়'], ['risks', 'Risks', 'ঝুঁকি'], ['clarifications', 'Pending clarifications', 'যা পরিষ্কার নয়']];

export function Crd() {
  const t = useT();
  const { id } = useParams();
  const { can } = useMe();
  const navigate = useNavigate();
  const { data: d, error, reload } = useLoad(`/crds/${id}`);
  if (!d) return <Loading error={error} />;
  const c = d.content;
  const post = (path: string, body: object = {}) => api(path, body).then(reload);
  const reqs = [...c.modules, ...c.functional];
  return (
    <Page title={`CRD v${d.version} · ${d.restaurant_name}`} sub={<><Badge value={d.status} options={CRD_STATUS} /> {d.note}</>} actions={<><PdfLinks path={`/crds/${d.id}/pdf`} /><Link className="button" to={`/customers/${d.customer_id}`}>{t('Customer', 'গ্রাহক')}</Link></>}>
      <Card title={t('Next step', 'পরের ধাপ')}>
        <div className="actions">
          {d.status === 'draft' && can('crd.manage') && <>
            <Btn kind="primary" onClick={() => post(`/crds/${d.id}/submit`)}>{t('Send for internal review', 'ভেতরের review-তে পাঠান')}</Btn>
            <Btn onClick={() => post(`/crds/${d.id}/refresh`)}>{t('Pull latest requirements', 'সর্বশেষ চাহিদা আনুন')}</Btn>
            <ActionForm label={t('Edit text', 'লেখা বদলান')} name="crd-text" fields={CRD_TEXT.map(([k, en, bn]) => field(k, en, bn, 'textarea'))} initial={Object.fromEntries(CRD_TEXT.map(([k]) => [k, c[k] ?? '']))} submit={(content) => api(`/crds/${d.id}`, { content }, 'PUT').then(reload)} />
          </>}
          {['internal_review', 'feasibility_review'].includes(d.status) && <Link className="button primary" to="/approvals">{t('Waiting for approval', 'অনুমোদনের অপেক্ষায়')}</Link>}
          {d.status === 'customer_review' && can('crd.manage', 'acceptance.record') && <ActionForm kind="primary" label={t('Record the customer’s decision', 'গ্রাহকের সিদ্ধান্ত লিখুন')} name="crd-decision" upload={{ customerId: d.customer_id, entity: 'crd', entityId: d.id }}
            fields={[field('approved', 'The customer approves this version', 'গ্রাহক এই version অনুমোদন করেছেন', 'check'), field('confirmed_by', 'Customer’s name', 'গ্রাহকের নাম', 'text', { required: true }), field('method', 'How they confirmed', 'কীভাবে নিশ্চিত করলেন', 'select', { options: CONFIRM_METHOD, required: true }), field('file', 'Signed document or written confirmation', 'স্বাক্ষরিত document বা লিখিত নিশ্চিতকরণ', 'file'), field('note', 'Note', 'নোট', 'textarea')]}
            submit={(v) => post(`/crds/${d.id}/customer-decision`, v)} />}
          {['approved', 'rejected', 'customer_review'].includes(d.status) && can('crd.manage') && <Btn onClick={async () => navigate(`/crds/${(await api(`/crds/${d.id}/revise`, {})).id}`)}>{t('Create revised version', 'নতুন version বানান')}</Btn>}
        </div>
        {d.confirmation?.approved && <div className="alert good">{t('Approved by the customer', 'গ্রাহক অনুমোদন করেছেন')}: {d.confirmation.confirmed_by ?? d.confirmation.change_request} · {day(d.approved_at)}</div>}
        <p className="muted">{t('Versions', 'Version')}: {d.versions.map((v: any) => <Link key={v.id} to={`/crds/${v.id}`} style={{ marginRight: 10 }}>v{v.version} ({t(labelOf(CRD_STATUS, v.status))})</Link>)}</p>
      </Card>
      <Card title={c.project_title}>
        {CRD_TEXT.map(([k, en, bn]) => <div key={k}><h3>{t(en, bn)}</h3><p className="pre">{c[k] || <span className="muted">—</span>}</p></div>)}
      </Card>
      <Card title={t('Modules and functional requirements', 'Module ও কাজের চাহিদা')}>
        <Table rows={reqs} columns={[{ head: 'Code', cell: (r: any) => r.code }, { head: t('Requirement', 'চাহিদা'), cell: (r: any) => <><b>{r.title}</b><div className="muted">{r.description}</div></> }, { head: t('Acceptance criteria', 'গ্রহণের শর্ত'), cell: (r: any) => r.acceptance || <Badge value={t('Missing', 'বাকি')} tone="bad" /> }, { head: 'Feasibility', cell: (r: any) => r.feasibility }]} />
        <p className="muted">{t('Write acceptance criteria from the customer page → Visits & requirements.', 'গ্রহণের শর্ত লিখুন গ্রাহকের page → Visit ও চাহিদা থেকে।')}</p>
      </Card>
      <Card title={t('Android printing workflow', 'Android থেকে printing')}><p><b>{c.android.status}</b></p><p>{c.android.statement}</p></Card>
      <ApprovalTrail rows={d.approvals} />
    </Page>
  );
}

/* ---------- quotation ---------- */
function ItemEditor({ items, set, kinds }: { items: any[]; set(v: any[]): void; kinds: boolean }) {
  const t = useT();
  const up = (i: number, k: string, v: unknown) => set(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div>
      {items.map((x, i) => <div className="grid" key={i}>
        {kinds && <select aria-label={t('Type', 'ধরন')} value={x.kind} onChange={(e) => up(i, 'kind', e.target.value)}>{QUOTE_ITEM_KIND.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select>}
        <input aria-label={t('Description', 'বিবরণ')} placeholder={t('Description', 'বিবরণ')} name="item-desc" value={x.desc} onChange={(e) => up(i, 'desc', e.target.value)} />
        <input aria-label={t('Quantity', 'পরিমাণ')} name="item-qty" type="number" min="0" step="any" value={x.qty} onChange={(e) => up(i, 'qty', e.target.value)} />
        <input aria-label={t('Price', 'দাম')} name="item-price" type="number" min="0" step="any" placeholder={t('Price', 'দাম')} value={x.unit_price} onChange={(e) => up(i, 'unit_price', e.target.value)} />
        <button type="button" onClick={() => set(items.filter((_, j) => j !== i))} disabled={items.length === 1}>{t('Remove', 'সরান')}</button>
      </div>)}
      <button type="button" onClick={() => set([...items, { kind: 'module', desc: '', qty: 1, unit_price: '' }])}>+ {t('Add item', 'Item যোগ করুন')}</button>
    </div>
  );
}
const num = (v: unknown) => (v === '' ? NaN : Number(v));
const blankItem = () => ({ kind: 'module', desc: '', qty: 1, unit_price: '' });

function QuotationForm({ initial, save, cancel }: { initial?: any; save(body: object): Promise<void>; cancel(): void }) {
  const t = useT();
  const [items, setItems] = useState<any[]>(initial?.items ?? [blankItem()]);
  const [milestones, setMilestones] = useState<string>((initial?.milestones ?? []).map((m: any) => `${m.title} | ${m.percent}`).join('\n'));
  const keys = ['title', 'discount', 'tax_rate', 'valid_until', 'delivery_date', 'timeline', 'support_terms', 'exclusions', 'exceptions'];
  const [v, set] = useState<Record<string, any>>(Object.fromEntries(keys.map((k) => [k, initial?.[k] ?? (k === 'discount' || k === 'tax_rate' ? 0 : '')])));
  const { busy, error, run } = useAction();
  const parsed = items.map((i) => ({ ...i, qty: num(i.qty), unit_price: num(i.unit_price) }));
  const s = totals(parsed.map((i) => ({ ...i, qty: i.qty || 0, unit_price: i.unit_price || 0 })), Number(v.discount) || 0, Number(v.tax_rate) || 0);
  const input = (k: string, label: string, type = 'text') => <div className={`field ${type === 'textarea' ? 'wide' : ''}`}><label>{label}{type === 'textarea' ? <textarea name={k} rows={2} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} /> : <input name={k} type={type} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />}</label></div>;
  return (
    <form className="actionform" data-testid="quotation-form" noValidate onSubmit={(e) => {
      e.preventDefault();
      run(() => save({ ...v, items: parsed, milestones: milestones.split('\n').filter((l) => l.trim()).map((l) => { const [title, percent] = l.split('|'); return { title: title.trim(), percent: Number(percent) }; }) }));
    }}>
      <div className="grid">{input('title', t('Title', 'শিরোনাম'))}{input('valid_until', t('Valid until', 'মেয়াদ'), 'date')}{input('delivery_date', t('Target delivery date', 'Delivery-র লক্ষ্য তারিখ'), 'date')}</div>
      <h3>{t('Items', 'Item')}</h3>
      <ItemEditor items={items} set={setItems} kinds />
      <div className="grid">{input('discount', t('Discount (needs management approval)', 'ছাড় (management অনুমোদন লাগে)'), 'number')}{input('tax_rate', t('Tax %', 'কর %'), 'number')}
        <div className="field"><label>{t('Total', 'মোট')}</label><b style={{ fontSize: '1.3rem' }}>{money(s.total)}</b>{s.recurring > 0 && <small className="muted">+ {money(s.recurring)} {t('recurring', 'নিয়মিত')}</small>}</div>
        <div className="field wide"><label>{t('Payment milestones, one per line:  name | percent', 'Payment-এর ধাপ, প্রতি লাইনে:  নাম | শতাংশ')}<textarea name="milestones" rows={3} value={milestones} onChange={(e) => setMilestones(e.target.value)} /></label></div>
        {input('timeline', t('Timeline', 'সময়সীমা'))}{input('support_terms', t('Support terms', 'Support-এর শর্ত'), 'textarea')}{input('exclusions', t('Exclusions', 'যা অন্তর্ভুক্ত নয়'), 'textarea')}{input('exceptions', t('Commercial exceptions (needs management approval)', 'বিশেষ শর্ত (management অনুমোদন লাগে)'), 'textarea')}
      </div>
      <ErrorBox error={error} />
      <div className="actions"><button type="submit" className="primary" disabled={busy}>{t('Save draft', 'খসড়া save')}</button><button type="button" onClick={cancel}>{t('Cancel', 'বাতিল')}</button></div>
    </form>
  );
}
export function NewQuotation({ customerId }: { customerId: number }) {
  const t = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="primary" data-testid="open-quotation" onClick={() => setOpen(true)}>+ {t('New quotation', 'নতুন quotation')}</button>;
  return <QuotationForm cancel={() => setOpen(false)} save={async (body) => navigate(`/quotations/${(await api(`/customers/${customerId}/quotations`, body)).id}`)} />;
}

export function Quotation() {
  const t = useT();
  const { id } = useParams();
  const { can } = useMe();
  const navigate = useNavigate();
  const { data: d, error, reload } = useLoad(`/quotations/${id}`);
  const [editing, setEditing] = useState(false);
  if (!d) return <Loading error={error} />;
  const post = (path: string, body: object = {}) => api(path, body).then(reload);
  const open = !d.superseded && can('quotation.manage');
  const s = d.totals;
  return (
    <Page title={`${d.number} · v${d.version}`} sub={<>{d.restaurant_name} · <Badge value={d.status} options={QUOTE_STATUS} />{d.superseded && <Badge value={t('Replaced', 'বদলানো')} tone="warn" />}</>} actions={<><PdfLinks path={`/quotations/${d.id}/pdf`} /><Link className="button" to={`/customers/${d.customer_id}`}>{t('Customer', 'গ্রাহক')}</Link></>}>
      <Card title={t('Next step', 'পরের ধাপ')}>
        <div className="actions">
          {open && d.status === 'draft' && <><Btn kind="primary" onClick={() => post(`/quotations/${d.id}/submit`)}>{t('Send for approval', 'অনুমোদনে পাঠান')}</Btn><button type="button" onClick={() => setEditing(!editing)}>{t('Edit', 'বদলান')}</button></>}
          {d.status === 'pending_approval' && <Link className="button primary" to="/approvals">{t('Waiting for approval', 'অনুমোদনের অপেক্ষায়')}</Link>}
          {open && d.status === 'approved' && <Btn kind="primary" onClick={() => post(`/quotations/${d.id}/send`)}>{t('Mark as sent', '“পাঠানো হয়েছে” লিখুন')}</Btn>}
          {open && ['sent', 'viewed', 'negotiation'].includes(d.status) && <>
            <ActionForm kind="primary" label={t('Customer accepted', 'গ্রাহক গ্রহণ করেছেন')} name="accept" upload={{ customerId: d.customer_id, entity: 'quotation', entityId: d.id }} fields={[field('confirmed_by', 'Customer’s name', 'গ্রাহকের নাম', 'text', { required: true }), field('method', 'How they confirmed', 'কীভাবে নিশ্চিত করলেন', 'select', { options: CONFIRM_METHOD, required: true }), field('file', 'Written confirmation', 'লিখিত নিশ্চিতকরণ', 'file', { required: true })]} submit={(v) => post(`/quotations/${d.id}/accept`, v)} />
            <ActionForm label={t('Viewed / negotiating / rejected', 'দেখেছেন / দরকষাকষি / বাতিল')} fields={[field('status', 'What happened', 'কী হল', 'select', { options: QUOTE_STATUS.filter((o) => ['viewed', 'negotiation', 'rejected'].includes(o[0])), required: true }), field('note', 'Note (needed if rejected)', 'নোট (বাতিল হলে লাগবে)', 'textarea')]} submit={(v) => post(`/quotations/${d.id}/mark`, v)} />
          </>}
          {open && !['draft', 'pending_approval', 'accepted'].includes(d.status) && <Btn onClick={async () => navigate(`/quotations/${(await api(`/quotations/${d.id}/revise`, {})).id}`)}>{t('Revise (new version)', 'নতুন version')}</Btn>}
          {d.status === 'accepted' && can('agreement.manage') && (!d.agreement || d.agreement.status === 'rejected') && <ActionForm kind="primary" label={t('Record signed agreement', 'স্বাক্ষরিত agreement লিখুন')} name="agreement" upload={{ customerId: d.customer_id, entity: 'agreement', entityId: d.id }} fields={[field('signatory', 'Signed by', 'স্বাক্ষরকারী', 'text', { required: true }), field('signed_on', 'Signed on', 'স্বাক্ষরের তারিখ', 'date', { required: true }), field('method', 'Method', 'পদ্ধতি', 'select', { options: CONFIRM_METHOD, required: true }), field('file', 'Signed agreement', 'স্বাক্ষরিত agreement', 'file', { required: true }), field('note', 'Note', 'নোট', 'textarea')]} submit={(v) => post(`/quotations/${d.id}/agreement`, v)} />}
        </div>
        {d.agreement && <p>Agreement: <Badge value={d.agreement.status} options={AGREEMENT_STATUS} /> · {d.agreement.signatory}</p>}
        {d.acceptance_note && <p className="muted">{d.acceptance_note}</p>}
        {editing && d.status === 'draft' && <QuotationForm initial={d} cancel={() => setEditing(false)} save={async (body) => { await api(`/quotations/${d.id}`, body, 'PUT'); setEditing(false); reload(); }} />}
      </Card>
      <Card title={d.title}>
        <Table rows={d.items.map((x: any, i: number) => ({ ...x, id: i }))} columns={[{ head: t('Type', 'ধরন'), cell: (x: any) => t(labelOf(QUOTE_ITEM_KIND, x.kind)) }, { head: t('Description', 'বিবরণ'), cell: (x: any) => x.desc }, { head: t('Qty', 'পরিমাণ'), num: true, cell: (x: any) => x.qty }, { head: t('Rate', 'দর'), num: true, cell: (x: any) => money(x.unit_price) }, { head: t('Amount', 'টাকা'), num: true, cell: (x: any) => money(x.qty * x.unit_price) }]} />
        <Facts items={[[t('Subtotal', 'যোগফল'), money(s.subtotal)], [t('Discount', 'ছাড়'), money(s.discount)], [`${t('Tax', 'কর')} ${d.tax_rate}%`, money(s.tax)], [t('Total', 'মোট'), money(s.total)], [t('Recurring', 'নিয়মিত'), money(s.recurring)], [t('Valid until', 'মেয়াদ'), day(d.valid_until)], [t('Delivery target', 'Delivery-র লক্ষ্য'), day(d.delivery_date)], [t('Timeline', 'সময়সীমা'), d.timeline]]} />
        {[[t('Payment milestones', 'Payment-এর ধাপ'), d.milestones.map((m: any) => `${m.title} — ${m.percent}%`).join('\n')], [t('Support terms', 'Support-এর শর্ত'), d.support_terms], [t('Exclusions', 'যা অন্তর্ভুক্ত নয়'), d.exclusions], [t('Commercial exceptions', 'বিশেষ শর্ত'), d.exceptions]].map(([k, v]) => v ? <div key={k}><h3>{k}</h3><p className="pre">{v}</p></div> : null)}
        <p className="muted">{t('Versions', 'Version')}: {d.versions.map((v: any) => <Link key={v.id} to={`/quotations/${v.id}`} style={{ marginRight: 10 }}>v{v.version} ({money(v.total)})</Link>)}</p>
      </Card>
      <ApprovalTrail rows={d.approvals} />
    </Page>
  );
}

/* ---------- invoices ---------- */
const invoiceFields = (): UiField[] => [field('invoice_date', 'Invoice date', 'Invoice-এর তারিখ', 'date', { required: true }), field('due_date', 'Due date', 'Due date', 'date', { required: true }), field('discount', 'Discount', 'ছাড়', 'number'), field('tax_rate', 'Tax %', 'কর %', 'number'), field('notes', 'Notes', 'নোট', 'textarea')];

function NewInvoice({ done }: { done(): void }) {
  const t = useT();
  const customers = useLoad('/customers?kind=customer&sort=name');
  const projects = useLoad<any[]>('/projects');
  const [customer, setCustomer] = useState('');
  const [items, setItems] = useState<any[]>([blankItem()]);
  const list: any[] = customers.data?.rows ?? [];
  const name = list.find((c) => String(c.id) === customer)?.restaurant_name;
  return (
    <Card title={t('New invoice', 'নতুন invoice')}>
      <div className="grid"><div className="field"><label>{t('Customer', 'গ্রাহক')}<select data-testid="invoice-customer" value={customer} onChange={(e) => setCustomer(e.target.value)}><option value="">{t('Choose…', 'বেছে নিন…')}</option>{list.map((c) => <option key={c.id} value={c.id}>{c.restaurant_name}</option>)}</select></label></div></div>
      {customer && <>
        <ItemEditor items={items} set={setItems} kinds={false} />
        <ActionForm open name="invoice" label={t('Invoice details', 'Invoice-এর বিবরণ')} fields={[field('project_id', 'Project', 'Project', 'select', { options: (projects.data ?? []).filter((p) => p.restaurant_name === name).map((p) => [String(p.id), [p.code, p.code]]) }), ...invoiceFields()]}
          submit={async (v) => { await api(`/customers/${customer}/invoices`, { ...v, items: items.map((i) => ({ desc: i.desc, qty: num(i.qty), unit_price: num(i.unit_price) })) }); setItems([blankItem()]); setCustomer(''); done(); }} />
      </>}
    </Card>
  );
}

export function Invoices() {
  const t = useT();
  const { can } = useMe();
  const { data, error, reload } = useLoad<any[]>('/invoices', { cache: true });
  return (
    <Page title={t('Invoices', 'Invoice')}>
      {can('invoice.manage') && <NewInvoice done={reload} />}
      <Card>{!data ? <Loading error={error} /> : <Table rows={data} to={(r) => `/invoices/${r.id}`} columns={[{ head: t('Number', 'নম্বর'), cell: (r) => r.number }, { head: t('Customer', 'গ্রাহক'), cell: (r) => r.restaurant_name }, { head: t('Due', 'Due'), cell: (r) => day(r.due_date) }, { head: t('Total', 'মোট'), num: true, cell: (r) => money(r.total) }, { head: t('Outstanding', 'বাকি'), num: true, cell: (r) => money(r.outstanding) }, { head: t('Status', 'অবস্থা'), cell: (r) => (r.payment_status ? <Badge value={r.payment_status} options={PAYMENT_STATUS} /> : <Badge value={r.status} options={INVOICE_STATUS} />) }]} />}</Card>
    </Page>
  );
}

export function Invoice() {
  const t = useT();
  const { id } = useParams();
  const { can } = useMe();
  const { data: d, error, reload } = useLoad(`/invoices/${id}`);
  if (!d) return <Loading error={error} />;
  const post = (path: string, body: object = {}) => api(path, body).then(reload);
  return (
    <Page title={d.number} sub={<>{d.restaurant_name} · {d.payment_status ? <Badge value={d.payment_status} options={PAYMENT_STATUS} /> : <Badge value={d.status} options={INVOICE_STATUS} />}</>} actions={<><PdfLinks path={`/invoices/${d.id}/pdf`} /><Link className="button" to={`/customers/${d.customer_id}`}>{t('Customer', 'গ্রাহক')}</Link></>}>
      <Card>
        <Facts items={[[t('Date', 'তারিখ'), day(d.invoice_date)], [t('Due', 'Due'), day(d.due_date)], [t('Project', 'Project'), d.project_code], [t('Discount', 'ছাড়'), money(d.discount)], [`${t('Tax', 'কর')} ${d.tax_rate}%`, money(d.tax)], [t('Total', 'মোট'), money(d.total)], [t('Paid', 'পরিশোধ'), money(d.paid)], [t('Outstanding', 'বাকি'), money(d.outstanding)]]} />
        <Table rows={d.items.map((x: any, i: number) => ({ ...x, id: i }))} columns={[{ head: t('Description', 'বিবরণ'), cell: (x: any) => x.desc }, { head: t('Qty', 'পরিমাণ'), num: true, cell: (x: any) => x.qty }, { head: t('Rate', 'দর'), num: true, cell: (x: any) => money(x.unit_price) }, { head: t('Amount', 'টাকা'), num: true, cell: (x: any) => money(x.qty * x.unit_price) }]} />
        {can('invoice.manage') && <div className="actions">
          {d.status === 'draft' && <Btn kind="primary" onClick={() => post(`/invoices/${d.id}/submit`)}>{t('Send for approval', 'অনুমোদনে পাঠান')}</Btn>}
          {d.status === 'issued' && d.outstanding > 0 && <ActionForm kind="primary" name="payment" label={t('Record payment', 'Payment লিখুন')} note={t('Write only the method and a reference number. Never card numbers, UPI PINs or passwords.', 'শুধু মাধ্যম ও reference নম্বর লিখুন। Card নম্বর, UPI PIN বা password কখনো নয়।')} fields={[field('amount', 'Amount', 'টাকা', 'number', { required: true }), field('method', 'Method', 'মাধ্যম', 'select', { options: PAY_METHOD, required: true }), field('reference', 'Reference', 'Reference'), field('paid_on', 'Received on', 'পাওয়ার তারিখ', 'date', { required: true })]} submit={(v) => post(`/invoices/${d.id}/payments`, v)} />}
          {d.status !== 'cancelled' && !d.payments.length && <ActionForm kind="danger" label={t('Cancel invoice', 'Invoice বাতিল')} fields={[field('reason', 'Reason', 'কারণ', 'textarea', { required: true })]} submit={(v) => post(`/invoices/${d.id}/cancel`, v)} />}
        </div>}
      </Card>
      <Card title={t('Payment history', 'Payment-এর ইতিহাস')}><Table rows={d.payments} columns={[{ head: t('Date', 'তারিখ'), cell: (p: any) => day(p.paid_on) }, { head: t('Method', 'মাধ্যম'), cell: (p: any) => t(labelOf(PAY_METHOD, p.method)) }, { head: 'Reference', cell: (p: any) => p.reference }, { head: t('Recorded by', 'কে লিখেছেন'), cell: (p: any) => p.recorded_by_name }, { head: t('Amount', 'টাকা'), num: true, cell: (p: any) => money(p.amount) }]} /></Card>
      <ApprovalTrail rows={d.approvals} />
    </Page>
  );
}
