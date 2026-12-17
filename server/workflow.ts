/** Maps real records of one customer onto the original 16 stages and their decisions. */
import { count, find, one } from './db';

export async function workflowState(c: any) {
  const cyc = { customer_id: c.id, cycle: c.cycle };
  const crdRows = await find('crds', cyc, { projection: { status: 1, version: 1 } });
  const crdPick = crdRows.sort((a, b) => Number(b.status === 'approved') - Number(a.status === 'approved') || b.version - a.version)[0];
  const quoteRows = await find('quotations', cyc, { projection: { id: 1, status: 1, superseded: 1 } });
  const quotePick = quoteRows.filter((x) => !x.superseded).sort((a, b) => Number(b.status === 'accepted') - Number(a.status === 'accepted') || b.id - a.id)[0];
  const agrRows = await find('agreements', cyc, { projection: { id: 1, status: 1 } });
  const agrPick = agrRows.sort((a, b) => Number(b.status === 'accepted') - Number(a.status === 'accepted') || b.id - a.id)[0];
  const r = {
    visits: await count('visits', { ...cyc, status: 'submitted' }),
    crd: crdPick?.status ?? null,
    quotes: quoteRows.length,
    quote: quotePick?.status ?? null,
    quote_approvals: await count('approvals', { entity_type: 'quotation', entity_id: { $in: quoteRows.map((x) => x.id) }, decision: 'approved' }),
    agreement: agrPick?.status ?? null,
  };
  const p = (await find('projects', { ...cyc, stage: { $ne: 'cancelled' } }, { sort: { id: -1 }, limit: 1 }))[0];
  const pid = p?.id ?? 0;
  const lastResult = await one('acceptances', { project_id: pid, stage: 'result' }, { sort: { id: -1 } });
  const lastChange = await one('change_requests', { project_id: pid }, { sort: { id: -1 } });
  const lastFeedback = await one('feedback', { customer_id: c.id }, { sort: { id: -1 } });
  const x = {
    demos: await count('demos', { project_id: pid }),
    accepted: lastResult ? lastResult.accepted : null,
    tested: await count('test_cases', { project_id: pid, result: { $ne: 'not_run' } }),
    open_defects: await count('defects', { project_id: pid, status: { $ne: 'verified' } }),
    customer_defects: await count('defects', { project_id: pid, source: 'customer' }),
    changes: await count('change_requests', { project_id: pid }),
    change_status: lastChange?.status ?? null,
    invoices: await count('invoices', { customer_id: c.id, status: 'issued' }),
    tickets: await count('tickets', { customer_id: c.id }),
    new_req: lastFeedback ? lastFeedback.new_requirement : null,
    feedback: await count('feedback', { customer_id: c.id }),
  };

  const delivered = p?.stage === 'delivered';
  const order = ['not_started', 'planning', 'development', 'internal_testing', 'customer_demo', 'customer_review', 'revision', 'approved', 'ready_for_deployment', 'delivered'];
  const at = p ? order.indexOf(p.stage === 'on_hold' ? p.held_from : p.stage) : -1;
  const interested = !['new', 'contacted', 'lost'].includes(c.status) || r.visits > 0;
  const priceOk = r.quote === 'accepted';
  const done = [
    true,
    interested || c.status === 'lost',
    r.visits > 0,
    r.crd === 'approved',
    r.quotes > 0,
    priceOk,
    r.agreement === 'accepted',
    at >= 3,
    at >= 4,
    x.demos > 0,
    x.accepted === true,
    delivered,
    x.invoices > 0,
    x.tickets > 0 || (delivered && x.feedback > 0),
    delivered && x.feedback > 0,
    c.cycle > 1,
  ];
  const yn = (v: boolean | null | undefined): 'yes' | 'no' | 'pending' => (v === null || v === undefined ? 'pending' : v ? 'yes' : 'no');
  const decisions: Record<string, 'yes' | 'no' | 'pending'> = {
    d_int: c.status === 'lost' && !r.visits ? 'no' : interested ? 'yes' : 'pending',
    d_clear: r.crd === 'approved' || r.crd === 'customer_review' ? 'yes' : r.crd === 'rejected' ? 'no' : 'pending',
    d_price: priceOk ? 'yes' : r.quote === 'negotiation' || r.quote === 'rejected' ? 'no' : 'pending',
    d_deal: priceOk && r.quote_approvals > 0 ? 'yes' : r.quote === 'rejected' ? 'no' : 'pending',
    d_agree: yn(r.agreement === 'accepted' ? true : r.agreement === 'rejected' ? false : null),
    d_work: at >= 4 ? 'yes' : x.open_defects > 0 ? 'no' : 'pending',
    d_sat: yn(x.accepted),
    d_def: x.changes > 0 ? 'no' : x.customer_defects > 0 ? 'yes' : 'pending',
    d_cr: !x.change_status ? 'pending' : ['customer_approved', 'in_development', 'qa_verified', 'accepted'].includes(x.change_status) ? 'yes' : x.change_status === 'rejected' ? 'no' : 'pending',
    d_new: c.cycle > 1 && !x.feedback ? 'yes' : yn(x.new_req),
  };
  const first = done.findIndex((d) => !d);
  return { stages: done.map((d, i) => ({ num: i + 1, done: d })), current: first < 0 ? 16 : first + 1, decisions, cycle: c.cycle, open_approvals: (await find('approvals', { customer_id: c.id, decision: 'pending' }, { projection: { type: 1 } })).map((a) => a.type) };
}
