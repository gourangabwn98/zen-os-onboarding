/** The customer's own requirement workspace (Customer Portal), sections A–F. Shared by server validation and the portal UI. */
import { validate, type Field, type L, type Opt } from './core';

const f = (key: string, en: string, bn: string, type: Field['type'] = 'text', extra: Partial<Field> = {}): Field => ({ key, label: [en, bn], type, ...extra });
const req = { required: true };
const IF_WEB = { key: 'needed', in: ['yes', 'not_sure'] };
export const PRIORITY3: Opt[] = [['high', ['High', 'বেশি']], ['medium', ['Medium', 'মাঝারি']], ['low', ['Low', 'কম']]];

export interface ReqSection { key: string; title: L; hint: L; fields: Field[]; uploads?: { category: string; label: L } }
export const REQ_SECTIONS: ReqSection[] = [
  { key: 'business', title: ['A. Business information', 'ক. ব্যবসার তথ্য'], hint: ['Tell us who you are. This appears on your documents.', 'আপনার পরিচয় দিন। এটি আপনার document-এ থাকবে।'], fields: [
    f('business_name', 'Business name', 'ব্যবসার নাম', 'text', req), f('business_type', 'Business type', 'ব্যবসার ধরন', 'text', req), f('address', 'Business address', 'ব্যবসার ঠিকানা', 'textarea', req),
    f('contact_person', 'Contact person', 'যোগাযোগের ব্যক্তি', 'text', req), f('phone', 'Phone', 'Phone', 'phone', req), f('email', 'Email', 'Email', 'email', req),
    f('description', 'Describe your business', 'আপনার ব্যবসার বিবরণ', 'textarea', req), f('links', 'Existing website or social media links', 'এখনকার website বা social media link', 'textarea'),
  ] },
  { key: 'website', title: ['B. Website requirements', 'খ. Website-এর চাহিদা'], hint: ['Skip the details if you do not need a website.', 'Website না লাগলে বিস্তারিত বাদ দিন।'], fields: [
    f('needed', 'Do you need a website?', 'Website লাগবে?', 'tri', req),
    f('purpose', 'Main purpose of the website', 'Website-এর প্রধান উদ্দেশ্য', 'textarea', { required: true, showIf: IF_WEB }), f('design_style', 'Preferred design style', 'কেমন design পছন্দ', 'text', { showIf: IF_WEB }),
    f('pages', 'Pages you need (e.g. Home, About, Menu, Contact)', 'কোন কোন page লাগবে (যেমন Home, About, Menu, Contact)', 'textarea', { required: true, showIf: IF_WEB }),
    f('homepage', 'Homepage content', 'Homepage-এ কী থাকবে', 'textarea', { showIf: IF_WEB }), f('about', 'About section', 'About অংশ', 'textarea', { showIf: IF_WEB }),
    f('services', 'Services / products to show', 'কোন service / product দেখাবেন', 'textarea', { showIf: IF_WEB }), f('contact_info', 'Contact information to show', 'কোন যোগাযোগের তথ্য দেখাবেন', 'textarea', { showIf: IF_WEB }),
    f('contact_form', 'Contact form?', 'Contact form লাগবে?', 'tri', { showIf: IF_WEB }), f('whatsapp', 'WhatsApp button?', 'WhatsApp button লাগবে?', 'tri', { showIf: IF_WEB }),
    f('booking', 'Online booking or enquiry?', 'Online booking বা enquiry?', 'tri', { showIf: IF_WEB }), f('blog', 'Blog / news?', 'Blog / খবর?', 'tri', { showIf: IF_WEB }),
    f('seo', 'Search engine (SEO) needs', 'Google-এ খুঁজে পাওয়ার (SEO) চাহিদা', 'textarea', { showIf: IF_WEB }), f('languages', 'Languages', 'ভাষা', 'text', { showIf: IF_WEB }),
    f('domain_hosting', 'Domain and hosting needs', 'Domain ও hosting-এর চাহিদা', 'textarea', { showIf: IF_WEB }),
  ] },
  { key: 'app', title: ['C. Application / software requirements', 'গ. Application / software-এর চাহিদা'], hint: ['For apps, dashboards and business software. Skip if not needed.', 'App, dashboard বা business software-এর জন্য। না লাগলে বাদ দিন।'], fields: [
    f('needed', 'Do you need an application or software?', 'Application বা software লাগবে?', 'tri', req),
    f('app_type', 'Type of application', 'Application-এর ধরন', 'text', { required: true, showIf: IF_WEB }), f('user_roles', 'Who will use it (user roles)', 'কারা ব্যবহার করবেন (user role)', 'textarea', { showIf: IF_WEB }),
    f('modules', 'Modules / features you need', 'কোন module / feature লাগবে', 'textarea', { required: true, showIf: IF_WEB }), f('workflows', 'Main workflows', 'প্রধান কাজের ধারা', 'textarea', { showIf: IF_WEB }),
    f('reports', 'Reports', 'Report', 'textarea', { showIf: IF_WEB }), f('notifications', 'Notifications', 'Notification', 'textarea', { showIf: IF_WEB }),
    f('integrations', 'Third-party integrations', 'অন্য system-এর সঙ্গে যোগ', 'textarea', { showIf: IF_WEB }), f('payments', 'Payment needs', 'Payment-এর চাহিদা', 'textarea', { showIf: IF_WEB }),
    f('existing_software', 'Software you use today', 'এখন কোন software ব্যবহার করেন', 'textarea', { showIf: IF_WEB }),
  ] },
  { key: 'branding', title: ['D. Design and branding', 'ঘ. Design ও branding'], hint: ['Upload your logo, images, videos and content files below.', 'নিচে logo, ছবি, video ও content file upload করুন।'], uploads: { category: 'design', label: ['Logo, images, videos, content', 'Logo, ছবি, video, content'] }, fields: [
    f('has_logo', 'Do you have a logo?', 'Logo আছে?', 'tri'), f('brand_colors', 'Brand colours', 'Brand-এর রং', 'text'),
    f('reference_sites', 'Websites or apps you like (links)', 'যে website বা app পছন্দ (link)', 'textarea'), f('design_preferences', 'Design preferences', 'Design নিয়ে পছন্দ', 'textarea'),
  ] },
  { key: 'technical', title: ['E. Technical requirements', 'ঙ. Technical চাহিদা'], hint: ['Never type passwords here. We will collect access details securely, in person.', 'এখানে কখনো password লিখবেন না। Access-এর তথ্য আমরা নিরাপদে, সামনাসামনি নেব।'], fields: [
    f('domain_owned', 'Do you already own a domain name?', 'Domain name আগে থেকে আছে?', 'tri'), f('domain_name', 'Domain name (if any)', 'Domain name (থাকলে)', 'text'),
    f('hosting_details', 'Hosting provider (no passwords)', 'Hosting provider (password নয়)', 'textarea'), f('existing_systems', 'Existing systems', 'এখনকার system', 'textarea'),
    f('integration_details', 'Integration details', 'যোগ করার বিস্তারিত', 'textarea'), f('devices', 'Devices it must work on', 'কোন device-এ চলতে হবে', 'text'), f('browsers', 'Browsers', 'Browser', 'text'),
  ] },
  { key: 'additional', title: ['F. Additional requirements', 'চ. অন্যান্য চাহিদা'], hint: ['Anything else, with attachments if helpful.', 'আর যা কিছু, দরকারে file সহ।'], uploads: { category: 'requirement', label: ['Attachments', 'File'] }, fields: [
    f('description', 'Anything else we should know', 'আর কী জানা দরকার', 'textarea'), f('priority', 'Overall priority', 'সামগ্রিক গুরুত্ব', 'select', { options: PRIORITY3, required: true }),
    f('timeline', 'Expected delivery timeline', 'কবের মধ্যে চান', 'text', req),
  ] },
];

export const REQ_STATUS: Opt[] = [
  ['draft', ['Draft', 'খসড়া']], ['submitted', ['Submitted — under review', 'জমা — review চলছে']], ['changes_requested', ['More information requested', 'আরও তথ্য চাওয়া হয়েছে']], ['approved', ['Approved', 'অনুমোদিত']],
];

export type ReqData = Record<string, Record<string, unknown>>;
/** Keeps only known keys as text, numbers as they are. */
export function cleanReq(d: any): ReqData {
  const out: ReqData = {};
  for (const s of REQ_SECTIONS) out[s.key] = Object.fromEntries(s.fields.filter((x) => d?.[s.key]?.[x.key] !== undefined).map((x) => [x.key, typeof d[s.key][x.key] === 'number' ? d[s.key][x.key] : String(d[s.key][x.key] ?? '').slice(0, 5000)]));
  return out;
}
export function sectionErrors(key: string, d: ReqData) {
  const s = REQ_SECTIONS.find((x) => x.key === key)!;
  return validate(s.fields, d[key] ?? {}).errors;
}
/** 'complete' | 'pending' (started, something missing) | 'empty' */
export function sectionState(key: string, d: ReqData): 'complete' | 'pending' | 'empty' {
  const filled = Object.values(d[key] ?? {}).some((v) => String(v ?? '').trim());
  if (!filled) return Object.keys(sectionErrors(key, d)).length ? 'empty' : 'complete';
  return Object.keys(sectionErrors(key, d)).length ? 'pending' : 'complete';
}
export const allErrors = (d: ReqData) => Object.fromEntries(REQ_SECTIONS.map((s) => [s.key, sectionErrors(s.key, d)]).filter(([, e]) => Object.keys(e as object).length));
