/** Gate conditions that are checked both when an approval is requested and when it is decided. */
import { count, find, one } from './db';
import type { L } from '../shared/core';

export interface Item { key: string; label: L; met: boolean; auto: boolean; mandatory: boolean }
const item = (key: string, en: string, bn: string, met: unknown, auto = false, mandatory = true): Item => ({ key, label: [en, bn], met: !!met, auto, mandatory });

export const latestVisit = (customerId: number, cycle: number) =>
  one('visits', { customer_id: customerId, cycle, status: 'submitted' }, { sort: { submitted_at: -1, id: -1 } });

export async function handoverChecklist(p: any): Promise<Item[]> {
  const h = p.handover ?? {};
  const v = await latestVisit(p.customer_id, p.cycle);
  const crd = await one('crds', { id: p.crd_id, status: 'approved' });
  const quote = await one('quotations', { id: p.quotation_id, status: 'accepted' });
  const agr = await one('agreements', { id: p.agreement_id, status: 'accepted' });
  const unassessed = { n: await count('requirements', { customer_id: p.customer_id, cycle: p.cycle, active: true, need: 'required', feasibility: { $in: ['not_assessed', 'not_feasible'] } }) };
  const printers = { n: await count('printers', { customer_id: p.customer_id, active: true }) };
  const pc = Number(v?.data?.printing?.printer_count);
  return [
    item('customer_verified', 'Customer information verified', 'গ্রাহকের তথ্য যাচাই হয়েছে', h.customer_verified),
    item('crd', 'Approved CRD attached', 'অনুমোদিত CRD যুক্ত', crd, true),
    item('quotation', 'Quotation attached', 'Quotation যুক্ত', quote, true),
    item('agreement', 'Agreement attached', 'Agreement যুক্ত', agr, true),
    item('scope_confirmed', 'Scope confirmed', 'পরিধি নিশ্চিত', h.scope_confirmed),
    item('exclusions_confirmed', 'Exclusions confirmed', 'বাদ থাকা কাজ নিশ্চিত', h.exclusions_confirmed),
    item('payment_confirmed', 'Payment terms confirmed', 'Payment-এর শর্ত নিশ্চিত', h.payment_confirmed),
    item('hardware', 'Hardware information recorded', 'Hardware-এর তথ্য লেখা', v?.data?.tech?.internet_stable, true),
    item('printers', 'Printer assessment completed', 'Printer যাচাই সম্পূর্ণ', v && Number.isFinite(pc) && printers!.n >= pc, true),
    item('android', 'Android printing expectations documented', 'Android printing-এর চাহিদা লেখা', v?.data?.android?.wants_android_print, true),
    item('feasibility', 'Technical feasibility completed', 'Technical feasibility সম্পূর্ণ', unassessed!.n === 0, true),
    item('pm', 'Project Manager assigned', 'Project Manager নিযুক্ত', p.pm_id, true),
    item('tl', 'Technical Lead assigned', 'Technical Lead নিযুক্ত', p.tl_id, true),
    item('developer', 'Developer assigned', 'Developer নিযুক্ত', p.developer_id, true),
    item('target_date', 'Target delivery date approved', 'Delivery-র লক্ষ্য তারিখ', p.target_date, true),
    item('advance_received', 'Advance payment received (recommended)', 'Advance পাওয়া গেছে (সুপারিশ)', h.advance_received, false, false),
  ];
}

/** Requirement codes that are part of the project's approved scope. */
export async function scopeRequirements(p: any) {
  const crd = await one('crds', { id: p.crd_id }, { projection: { content: 1 } });
  const codes = [...(crd?.content?.modules ?? []), ...(crd?.content?.functional ?? [])].map((r: any) => r.code);
  return find('requirements', { customer_id: p.customer_id, code: { $in: codes } }, { sort: { id: 1 } });
}

export async function testBlockers(p: any): Promise<L[]> {
  const out: L[] = [];
  const open = await count('defects', { project_id: p.id, status: { $ne: 'verified' }, severity: { $in: ['critical', 'high'] } });
  if (open) out.push([`${open} Critical or High defect(s) not verified as fixed`, `${open}টি Critical বা High defect এখনো যাচাই হয়নি`]);
  const tests = await find('test_cases', { project_id: p.id }, { projection: { requirement_id: 1, result: 1 } });
  const uncovered = (await scopeRequirements(p)).filter((r) => {
    const own = tests.filter((t) => t.requirement_id === r.id);
    return !own.length || own.some((t) => t.result !== 'pass');
  });
  if (uncovered.length) out.push([`Requirements without a full passing test: ${uncovered.map((r) => r.code).join(', ')}`, `যেসব চাহিদার সব test পাস করেনি: ${uncovered.map((r) => r.code).join(', ')}`]);
  return out;
}
export async function releaseBlockers(p: any) {
  const out = await testBlockers(p);
  const a = await one('acceptances', { project_id: p.id, stage: 'result' }, { sort: { id: -1 } });
  if (!a?.accepted) out.push(['Customer acceptance of the result is not recorded', 'ফলাফলে গ্রাহকের গ্রহণ লেখা নেই']);
  return out;
}

export async function deliveryChecklist(p: any): Promise<Item[]> {
  const c = await one('customers', { id: p.customer_id }, { projection: { android_requested: 1, android_status: 1 } });
  const d = p.delivery ?? {};
  const mods = (await scopeRequirements(p)).map((r) => r.module_key);
  const acc = await one('acceptances', { project_id: p.id, stage: 'delivery' }, { sort: { id: -1 } });
  const training = (key: string, en: string, bn: string, moduleKey: string) =>
    mods.includes(moduleKey) ? item(key, en, bn, d[key]) : item(key, `${en} (not in scope)`, `${bn} (পরিধিতে নেই)`, true, true);
  return [
    item('release', 'Approved release', 'Release অনুমোদিত', p.stage === 'ready_for_deployment' || p.stage === 'delivered', true),
    item('production_config', 'Production configuration verified', 'Production setting যাচাই', d.production_config),
    item('customer_account', 'Customer account created', 'গ্রাহকের account তৈরি', d.customer_account),
    item('staff_accounts', 'Authorised staff accounts created', 'অনুমোদিত staff account তৈরি', d.staff_accounts),
    item('training_customer', 'Customer training completed', 'গ্রাহক প্রশিক্ষণ শেষ', d.training_customer),
    item('training_admin', 'Admin training completed', 'Admin প্রশিক্ষণ শেষ', d.training_admin),
    training('training_waiter', 'Waiter training completed', 'Waiter প্রশিক্ষণ শেষ', 'waiter'),
    training('training_kitchen', 'Kitchen training completed', 'Kitchen প্রশিক্ষণ শেষ', 'kds'),
    item('printer_setup', 'Printer setup verified', 'Printer setup যাচাই', d.printer_setup),
    c!.android_requested
      ? item('android_verified', 'Android printing compatibility verified', 'Android printing compatibility যাচাই', ['compatible', 'alternative_required'].includes(c!.android_status), true)
      : item('android_verified', 'Android printing (not requested)', 'Android printing (চাওয়া হয়নি)', true, true),
    item('documentation', 'Customer documentation delivered', 'গ্রাহকের documentation দেওয়া', d.documentation),
    item('support_shared', 'Support contact shared', 'Support-এর যোগাযোগ দেওয়া', d.support_shared),
    item('delivery_record', 'Delivery date and version recorded', 'Delivery-র তারিখ ও version লেখা', d.delivery_date && d.version, true),
    item('delivery_acceptance', 'Delivery acceptance recorded', 'Delivery গ্রহণ লেখা', acc?.accepted, true),
  ];
}
