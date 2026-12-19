/** Online payments: labels and price rules shared by the server and the portals. */
import { round2, type Opt } from './core';
const o = (v: string, en: string, bn: string): Opt => [v, [en, bn]];

export const ORDER_STATUS: Opt[] = [
  o('created', 'Started', 'শুরু হয়েছে'), o('pending', 'Pending', 'অপেক্ষায়'), o('paid', 'Paid', 'পরিশোধিত'), o('failed', 'Failed', 'ব্যর্থ'), o('expired', 'Not completed', 'সম্পূর্ণ হয়নি'),
  o('review', 'Needs review', 'যাচাই দরকার'), o('partially_refunded', 'Partly refunded', 'আংশিক ফেরত'), o('refunded', 'Refunded', 'ফেরত দেওয়া হয়েছে'),
];
export const ORDER_TONE: Record<string, string> = { paid: 'good', created: 'warn', pending: 'warn', failed: 'bad', expired: '', review: 'bad', partially_refunded: 'warn', refunded: 'warn' };
export const REFUND_STATUS: Opt[] = [o('pending', 'Pending', 'অপেক্ষায়'), o('completed', 'Completed', 'সম্পূর্ণ'), o('failed', 'Failed', 'ব্যর্থ')];
/** Orders whose money was received (refunds come later and do not undo that). */
export const PAID_STATES = ['paid', 'partially_refunded', 'refunded'];
export const PRODUCT_KIND: Opt[] = [o('service', 'Service', 'Service'), o('product', 'Product', 'Product')];

/** Prices are stored and shown including GST; the tax inside the price is worked out from the rate. */
export function gstSplit(inclusive: number, rate: number) {
  const taxable = round2((inclusive * 100) / (100 + rate));
  return { taxable, gst: round2(inclusive - taxable) };
}
