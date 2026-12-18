/**
 * Sales playbook for the Salesman Portal — everything a new salesperson needs so they never have to memorise a script:
 *  - discovery templates per business category (questions are stored in visit data under portal.discovery),
 *  - opening lines, objection handling and common customer questions,
 *  - per-stage guidance (what / why / what to say / what to collect / how to complete),
 *  - Help & Learning articles.
 * All text is [English, বাংলা]. Shared by the server (validation of discovery answers) and the portal (screens).
 */
import type { Field, L } from './core';
import type { StageKey } from './lifecycle';

const tri = (key: string, en: string, bn: string, required = false): Field => ({ key, label: [en, bn], type: 'tri', required });
const txt = (key: string, en: string, bn: string, required = false, type: Field['type'] = 'text'): Field => ({ key, label: [en, bn], type, required });
const num = (key: string, en: string, bn: string, required = false): Field => ({ key, label: [en, bn], type: 'number', required });
const sel = (key: string, en: string, bn: string, options: [string, string, string][], required = false): Field =>
  ({ key, label: [en, bn], type: 'select', required, options: options.map(([v, e, b]) => [v, [e, b]] as const) });

export interface QuestionGroup { title: L; fields: Field[] }
export interface Objection { says: L; reply: L }
export interface Discovery { opening: L; groups: QuestionGroup[]; objections: Objection[]; faqs: Objection[]; next: L[] }

const COMMON_OBJECTIONS: Objection[] = [
  { says: ['“It is too expensive.”', '“অনেক দাম।”'],
    reply: ['“I understand. Let us first agree on what you really need — then our team prepares a price only for that. You are never charged for things you did not ask for.”', '“বুঝতে পারছি। আগে ঠিক করি আপনার আসলে কী লাগবে — তারপর আমাদের দল শুধু তার দাম দেবে। যা চাননি তার জন্য কখনো টাকা লাগবে না।”'] },
  { says: ['“We are fine with our current way.”', '“এখন যেভাবে চলছে তাতেই ঠিক আছে।”'],
    reply: ['“That is good to hear. May I ask what takes the most time on a busy day? If nothing, I will not waste your time.”', '“শুনে ভালো লাগল। ব্যস্ত দিনে কোন কাজে সবচেয়ে বেশি সময় যায় জানতে পারি? কিছু না থাকলে আপনার সময় নষ্ট করব না।”'] },
  { says: ['“I need time to think.”', '“ভাবার জন্য সময় লাগবে।”'],
    reply: ['“Of course. Which day suits you for a short call? I will also share a written summary so you can discuss it with your partners.”', '“অবশ্যই। কোন দিন একটা ছোট call করলে সুবিধা হবে? আমি একটা লিখিত সারাংশও দেব, যাতে partner-দের সঙ্গে আলোচনা করতে পারেন।”'] },
  { says: ['“My staff will not learn new software.”', '“আমার staff নতুন software শিখবে না।”'],
    reply: ['“Training is part of our delivery, in Bengali or English. We stay with your team until they are comfortable.”', '“Delivery-র মধ্যেই বাংলা বা English-এ training থাকে। আপনার staff স্বচ্ছন্দ না হওয়া পর্যন্ত আমরা পাশে থাকি।”'] },
  { says: ['“Will it work with my printer / devices?”', '“আমার printer / device-এ চলবে?”'],
    reply: ['“I will note the exact model now. Our technical team tests every device before anything is promised.”', '“আমি এখনই সঠিক model লিখে নিচ্ছি। কিছু প্রতিশ্রুতি দেওয়ার আগে আমাদের technical team প্রতিটি device test করে।”'] },
];
const COMMON_FAQS: Objection[] = [
  { says: ['“How much will it cost?”', '“কত খরচ হবে?”'],
    reply: ['Never quote a price yourself. Say: “Prices depend on what you need. After this visit our team prepares a written quotation, approved by management.”', 'নিজে কখনো দাম বলবেন না। বলুন: “খরচ নির্ভর করে আপনার কী লাগবে তার উপর। এই visit-এর পরে আমাদের দল management-অনুমোদিত লিখিত quotation দেবে।”'] },
  { says: ['“When will it be ready?”', '“কবে তৈরি হবে?”'],
    reply: ['Do not promise a date. Say: “The project team gives a target date after the requirements are approved.”', 'তারিখের প্রতিশ্রুতি দেবেন না। বলুন: “চাহিদা অনুমোদনের পরে project team লক্ষ্য তারিখ জানাবে।”'] },
  { says: ['“Is my data safe?”', '“আমার তথ্য নিরাপদ?”'],
    reply: ['“Your data belongs to you. Access is protected by passwords and roles. We never ask for your bank PIN or OTP.”', '“আপনার তথ্য আপনারই। Password ও role দিয়ে সুরক্ষিত। আমরা কখনো bank-এর PIN বা OTP চাই না।”'] },
];

export const DISCOVERY: Record<string, Discovery> = {
  restaurant: {
    opening: ['“Hello, we’re from eZentix Labs. We’d like to understand how your restaurant handles orders, the kitchen and billing today, so we can suggest what genuinely helps.”', '“নমস্কার, আমরা eZentix Labs থেকে এসেছি। আপনার restaurant-এ এখন order, kitchen আর billing কীভাবে চলে বুঝতে চাই, যাতে সত্যিই কাজে লাগে এমন কিছু বলতে পারি।”'],
    groups: [
      { title: ['Ordering and billing', 'Order ও billing'], fields: [
        tri('r_pos', 'Do you use a POS / billing software now?', 'এখন কোনো POS / billing software ব্যবহার করেন?'),
        txt('r_pos_name', 'Which software, and what do you dislike about it?', 'কোন software, কী অসুবিধা হয়?'),
        tri('r_qr', 'Do you use QR menus?', 'QR menu ব্যবহার করেন?'),
        tri('r_apps', 'Do you take orders from food delivery apps?', 'Food delivery app থেকে order নেন?'),
      ] },
      { title: ['Online presence', 'Online উপস্থিতি'], fields: [tri('r_website', 'Do you have a website?', 'Website আছে?')] },
      { title: ['Daily problems', 'রোজকার সমস্যা'], fields: [txt('r_daily', 'What problems do you face every day?', 'রোজ কী কী সমস্যায় পড়েন?', false, 'textarea')] },
    ],
    objections: COMMON_OBJECTIONS,
    faqs: [{ says: ['“Do I need a computer?”', '“Computer লাগবে?”'], reply: ['“Not necessarily. We record what you have; many restaurants run on Android phones and tablets.”', '“দরকার নেই। আপনার যা আছে তা লিখে নিই; অনেক restaurant Android phone ও tablet-এই চলে।”'] }, ...COMMON_FAQS],
    next: [['Collect printer models with photos', 'ছবিসহ printer model নিন'], ['Agree a follow-up date before leaving', 'যাওয়ার আগে follow-up-এর তারিখ ঠিক করুন']],
  },
  retail: {
    opening: ['“Hello, we’re from eZentix Labs. Could you show me how a sale happens here — from the customer picking an item to the bill?”', '“নমস্কার, আমরা eZentix Labs থেকে এসেছি। এখানে একটা বিক্রি কীভাবে হয় — জিনিস বাছা থেকে bill পর্যন্ত — একটু দেখাবেন?”'],
    groups: [
      { title: ['Sales and billing', 'বিক্রি ও billing'], fields: [
        sel('rt_billing', 'How do you make bills today?', 'এখন bill কীভাবে করেন?', [['manual', 'By hand', 'হাতে লিখে'], ['software', 'Billing software', 'Billing software'], ['none', 'No bills', 'Bill করা হয় না']], true),
        tri('rt_gst', 'Do you need GST invoices?', 'GST invoice লাগে?'),
        tri('rt_online', 'Do you take orders online or on WhatsApp?', 'Online বা WhatsApp-এ order নেন?'),
      ] },
      { title: ['Stock', 'Stock'], fields: [
        num('rt_items', 'About how many different products?', 'আনুমানিক কত রকম জিনিস?'),
        tri('rt_barcode', 'Do your products have barcodes?', 'জিনিসে barcode আছে?', true),
        tri('rt_stock', 'Do you track stock levels?', 'Stock-এর হিসাব রাখেন?', true),
      ] },
      { title: ['Daily problems', 'রোজকার সমস্যা'], fields: [txt('rt_problem', 'What is the biggest daily problem?', 'রোজকার সবচেয়ে বড় সমস্যা কী?', true, 'textarea')] },
    ],
    objections: COMMON_OBJECTIONS, faqs: COMMON_FAQS,
    next: [['Note the barcode printer / scanner models if any', 'Barcode printer / scanner থাকলে model লিখুন'], ['Agree a follow-up date', 'Follow-up-এর তারিখ ঠিক করুন']],
  },
  healthcare: {
    opening: ['“Hello, we’re from eZentix Labs. We’d like to understand how appointments, billing and stock work here. We will not look at any patient information.”', '“নমস্কার, আমরা eZentix Labs থেকে এসেছি। এখানে appointment, billing আর stock কীভাবে চলে বুঝতে চাই। কোনো রোগীর তথ্য আমরা দেখব না।”'],
    groups: [
      { title: ['Your practice', 'আপনার প্রতিষ্ঠান'], fields: [
        sel('hc_type', 'Type of practice', 'প্রতিষ্ঠানের ধরন', [['clinic', 'Clinic', 'Clinic'], ['pharmacy', 'Pharmacy', 'ওষুধের দোকান'], ['diagnostic', 'Diagnostic centre', 'Diagnostic centre'], ['hospital', 'Hospital / nursing home', 'Hospital / nursing home']], true),
        txt('hc_appointments', 'How do patients book appointments?', 'রোগী কীভাবে appointment নেন?', true),
        sel('hc_records', 'Where are visit records kept?', 'রোগী-সংক্রান্ত record কোথায় থাকে?', [['paper', 'On paper', 'কাগজে'], ['software', 'In software', 'Software-এ'], ['none', 'Not kept', 'রাখা হয় না']]),
      ] },
      { title: ['Billing and stock', 'Billing ও stock'], fields: [
        txt('hc_billing', 'How is billing done?', 'Billing কীভাবে হয়?'),
        tri('hc_expiry', 'Do you need medicine stock and expiry tracking?', 'ওষুধের stock ও মেয়াদের হিসাব লাগবে?'),
      ] },
      { title: ['Daily problems', 'রোজকার সমস্যা'], fields: [txt('hc_problem', 'What is the biggest daily problem?', 'রোজকার সবচেয়ে বড় সমস্যা কী?', true, 'textarea')] },
    ],
    objections: COMMON_OBJECTIONS,
    faqs: [{ says: ['“Can you see our patients’ data?”', '“আপনারা কি রোগীদের তথ্য দেখতে পাবেন?”'], reply: ['“No. Never photograph or write down patient details during this visit.”', '“না। এই visit-এ রোগীর কোনো তথ্যের ছবি তুলবেন না বা লিখবেন না।”'] }, ...COMMON_FAQS],
    next: [['Do not record any patient information', 'রোগীর কোনো তথ্য লিখবেন না'], ['Agree a follow-up date', 'Follow-up-এর তারিখ ঠিক করুন']],
  },
  education: {
    opening: ['“Hello, we’re from eZentix Labs. We’d like to understand how admissions, fees and attendance work here.”', '“নমস্কার, আমরা eZentix Labs থেকে এসেছি। এখানে ভর্তি, fees আর হাজিরা কীভাবে চলে বুঝতে চাই।”'],
    groups: [
      { title: ['Your institution', 'আপনার প্রতিষ্ঠান'], fields: [
        sel('ed_type', 'Type of institution', 'প্রতিষ্ঠানের ধরন', [['school', 'School', 'School'], ['coaching', 'Coaching centre', 'Coaching centre'], ['training', 'Training institute', 'Training institute'], ['college', 'College', 'College']], true),
        num('ed_students', 'About how many students?', 'আনুমানিক কতজন ছাত্রছাত্রী?', true),
      ] },
      { title: ['Fees and attendance', 'Fees ও হাজিরা'], fields: [
        txt('ed_fees', 'How are fees collected and tracked?', 'Fees কীভাবে নেওয়া ও হিসাব রাখা হয়?', true),
        tri('ed_attendance', 'Do you need attendance tracking?', 'হাজিরার হিসাব লাগবে?'),
        txt('ed_parents', 'How do you contact parents?', 'অভিভাবকদের সঙ্গে কীভাবে যোগাযোগ করেন?'),
        tri('ed_online', 'Do you run online classes?', 'Online class হয়?'),
      ] },
      { title: ['Daily problems', 'রোজকার সমস্যা'], fields: [txt('ed_problem', 'What is the biggest daily problem?', 'রোজকার সবচেয়ে বড় সমস্যা কী?', true, 'textarea')] },
    ],
    objections: COMMON_OBJECTIONS, faqs: COMMON_FAQS,
    next: [['Ask who approves purchases (owner, principal, committee)', 'কেনার অনুমোদন কে দেন জিজ্ঞাসা করুন (মালিক, principal, committee)'], ['Agree a follow-up date', 'Follow-up-এর তারিখ ঠিক করুন']],
  },
  manufacturing: {
    opening: ['“Hello, we’re from eZentix Labs. Could you walk me through how an order moves from enquiry to dispatch?”', '“নমস্কার, আমরা eZentix Labs থেকে এসেছি। একটা order কীভাবে enquiry থেকে dispatch পর্যন্ত যায়, একটু বুঝিয়ে বলবেন?”'],
    groups: [
      { title: ['Products and orders', 'পণ্য ও order'], fields: [
        txt('mf_product', 'What do you make?', 'কী তৈরি করেন?', true),
        txt('mf_orders', 'How are customer orders tracked?', 'গ্রাহকের order-এর হিসাব কীভাবে রাখেন?', true),
        num('mf_staff', 'About how many workers?', 'আনুমানিক কতজন কর্মী?'),
      ] },
      { title: ['Materials and production', 'কাঁচামাল ও উৎপাদন'], fields: [
        tri('mf_inventory', 'Do you track raw-material stock?', 'কাঁচামালের stock-এর হিসাব রাখেন?', true),
        tri('mf_planning', 'Do you need production planning?', 'উৎপাদনের পরিকল্পনা লাগবে?'),
      ] },
      { title: ['Daily problems', 'রোজকার সমস্যা'], fields: [txt('mf_problem', 'What is the biggest daily problem?', 'রোজকার সবচেয়ে বড় সমস্যা কী?', true, 'textarea')] },
    ],
    objections: COMMON_OBJECTIONS, faqs: COMMON_FAQS,
    next: [['Ask for a sample order sheet or register (photo)', 'একটা order sheet বা register-এর ছবি চান'], ['Agree a follow-up date', 'Follow-up-এর তারিখ ঠিক করুন']],
  },
  service: {
    opening: ['“Hello, we’re from eZentix Labs. How do your customers book your service today, and how do you bill them?”', '“নমস্কার, আমরা eZentix Labs থেকে এসেছি। এখন আপনার গ্রাহক কীভাবে service book করেন, আর bill কীভাবে হয়?”'],
    groups: [
      { title: ['Your service', 'আপনার service'], fields: [
        txt('sv_type', 'What service do you provide?', 'কী service দেন?', true),
        txt('sv_booking', 'How do customers book?', 'গ্রাহক কীভাবে book করেন?', true),
        num('sv_staff', 'How many staff?', 'কতজন staff?'),
      ] },
      { title: ['Billing and reminders', 'Billing ও reminder'], fields: [
        txt('sv_billing', 'How do you invoice customers?', 'গ্রাহককে কীভাবে invoice দেন?'),
        tri('sv_reminders', 'Do you need customer reminders?', 'গ্রাহককে reminder পাঠানো দরকার?'),
      ] },
      { title: ['Daily problems', 'রোজকার সমস্যা'], fields: [txt('sv_problem', 'What is the biggest daily problem?', 'রোজকার সবচেয়ে বড় সমস্যা কী?', true, 'textarea')] },
    ],
    objections: COMMON_OBJECTIONS, faqs: COMMON_FAQS,
    next: [['Agree a follow-up date', 'Follow-up-এর তারিখ ঠিক করুন']],
  },
  other: {
    opening: ['“Hello, we’re from eZentix Labs. Could you tell me about your business and how you handle customers today?”', '“নমস্কার, আমরা eZentix Labs থেকে এসেছি। আপনার ব্যবসা আর এখন গ্রাহকদের কীভাবে সামলান একটু বলবেন?”'],
    groups: [
      { title: ['Your business', 'আপনার ব্যবসা'], fields: [
        txt('ot_what', 'Describe the business in one line', 'এক লাইনে ব্যবসার বিবরণ', true),
        txt('ot_process', 'How do you handle customers and orders today?', 'এখন গ্রাহক ও order কীভাবে সামলান?', true, 'textarea'),
      ] },
      { title: ['Daily problems', 'রোজকার সমস্যা'], fields: [txt('ot_problem', 'What is the biggest daily problem?', 'রোজকার সবচেয়ে বড় সমস্যা কী?', true, 'textarea')] },
    ],
    objections: COMMON_OBJECTIONS, faqs: COMMON_FAQS,
    next: [['Agree a follow-up date', 'Follow-up-এর তারিখ ঠিক করুন']],
  },
};
/** The discovery template for a category; an unknown or empty category is treated as restaurant (the original behaviour). */
export const discoveryFor = (category: unknown) => DISCOVERY[String(category || 'restaurant')] ?? DISCOVERY.other;
export const isFood = (category: unknown) => !category || category === 'restaurant';
export const discoveryFields = (category: unknown) => discoveryFor(category).groups.flatMap((g) => g.fields);
/** Every discovery key of every category (the server keeps only these under portal.discovery). */
export const ALL_DISCOVERY_FIELDS: Field[] = Object.values(DISCOVERY).flatMap((d) => d.groups.flatMap((g) => g.fields));

/* ---------------- per-stage guidance: what / why / what to say / what to collect / how to complete ---------------- */
export interface StageGuide { what: L; why: L; say: L; collect: L; how: L; approval: L }
export const STAGE_GUIDE: Record<StageKey, StageGuide> = {
  lead: {
    what: ['Record every new business you meet or hear about.', 'যে নতুন ব্যবসার সঙ্গে দেখা হয় বা খবর পান, সব লিখে রাখুন।'],
    why: ['A lead that is not written down is forgotten. The record lets the team follow up even if you are away.', 'না লিখলে Lead হারিয়ে যায়। লেখা থাকলে আপনি না থাকলেও দল follow-up করতে পারে।'],
    say: ['“May I note your number so our team can share details?”', '“আপনার নম্বরটা লিখে নিতে পারি, যাতে আমাদের দল বিস্তারিত জানাতে পারে?”'],
    collect: ['Business name, contact person, phone, category, location, source and a follow-up date.', 'ব্যবসার নাম, যোগাযোগের ব্যক্তি, phone, বিভাগ, location, উৎস আর follow-up-এর তারিখ।'],
    how: ['Save the lead. The app warns you if it may already exist.', 'Lead save করুন। আগে থেকে থাকলে app সতর্ক করবে।'],
    approval: ['No approval needed.', 'অনুমোদন লাগে না।'],
  },
  contact: {
    what: ['Call the lead, introduce eZentix Labs and find out whether they are interested.', 'Lead-কে call করে eZentix Labs-এর পরিচয় দিন, আগ্রহ আছে কিনা জানুন।'],
    why: ['Interest decides whether a visit is worth the time.', 'আগ্রহ থেকেই ঠিক হয় visit-এ সময় দেওয়া ঠিক কিনা।'],
    say: ['“Hello, this is {me} from eZentix Labs. We help businesses like yours manage orders and billing. Could I visit for 20 minutes to understand your work?”', '“নমস্কার, আমি eZentix Labs থেকে {me} বলছি। আপনার মতো ব্যবসার order আর billing সহজ করতে আমরা সাহায্য করি। আপনার কাজ বুঝতে ২০ মিনিটের জন্য আসতে পারি?”'],
    collect: ['Whether they are interested, the decision maker, and a visit date.', 'আগ্রহ আছে কিনা, কে সিদ্ধান্ত নেন, আর visit-এর তারিখ।'],
    how: ['Use “Record conversation” and choose the outcome. Interested → book the visit as a follow-up.', '“কথোপকথন লিখুন” দিয়ে ফলাফল বেছে নিন। আগ্রহী হলে visit-কে follow-up হিসেবে দিন।'],
    approval: ['No approval needed.', 'অনুমোদন লাগে না।'],
  },
  visit: {
    what: ['Meet the customer and complete the guided visit, one step at a time.', 'গ্রাহকের সঙ্গে দেখা করে ধাপে ধাপে guided visit সম্পূর্ণ করুন।'],
    why: ['The visit is the source of every requirement, price and delivery promise later.', 'পরের সব চাহিদা, দাম ও delivery এই visit থেকেই আসে।'],
    say: ['Use the opening line and questions shown on each step of the visit.', 'Visit-এর প্রতিটি ধাপে দেখানো কথা ও প্রশ্ন ব্যবহার করুন।'],
    collect: ['Business details, problems, devices, printers, needed modules and extra requirements, with photos.', 'ব্যবসার তথ্য, সমস্যা, device, printer, দরকারি module ও অতিরিক্ত চাহিদা, ছবিসহ।'],
    how: ['Every step must turn green (the server checks the answers). Then submit on the last step.', 'প্রতিটি ধাপ সবুজ হতে হবে (server উত্তর যাচাই করে)। তারপর শেষ ধাপে জমা দিন।'],
    approval: ['After you submit, Admin reviews the visit.', 'জমা দেওয়ার পরে Admin visit review করেন।'],
  },
  requirements: {
    what: ['Wait for Admin to review your visit; fix anything they ask for.', 'Admin-এর visit review-এর অপেক্ষা করুন; কিছু ঠিক করতে বললে করুন।'],
    why: ['Clear requirements prevent wrong prices and unhappy customers.', 'স্পষ্ট চাহিদা থাকলে ভুল দাম আর অখুশি গ্রাহক এড়ানো যায়।'],
    say: ['“Our team is checking your requirements. I will call you as soon as the proposal is ready.”', '“আমাদের দল আপনার চাহিদা দেখছে। Proposal তৈরি হলেই আপনাকে call করব।”'],
    collect: ['Any missing information Admin asks for.', 'Admin যে তথ্য চান।'],
    how: ['Correct the steps marked “Needs Attention” and resubmit.', '“মনোযোগ দরকার” লেখা ধাপ ঠিক করে আবার জমা দিন।'],
    approval: ['Admin approves, rejects or asks for corrections.', 'Admin অনুমোদন, বাতিল বা সংশোধন চান।'],
  },
  proposal: {
    what: ['Pre-Sales prepares the requirement document (CRD); you help the customer review and approve it.', 'Pre-Sales চাহিদার document (CRD) তৈরি করেন; আপনি গ্রাহককে দেখে অনুমোদন দিতে সাহায্য করেন।'],
    why: ['The customer must agree to the scope in writing before any price is given.', 'দাম দেওয়ার আগে গ্রাহককে লিখিতভাবে পরিধিতে সম্মত হতে হয়।'],
    say: ['“This document lists everything we understood. Please check that nothing is missing or wrong.”', '“এই document-এ আমরা যা বুঝেছি সব আছে। কিছু বাদ বা ভুল আছে কিনা দেখে নিন।”'],
    collect: ['The customer’s comments and their signed confirmation.', 'গ্রাহকের মতামত ও স্বাক্ষরিত নিশ্চিতকরণ।'],
    how: ['Record every conversation. Approval is recorded by the team with the signed confirmation.', 'প্রতিটি কথোপকথন লিখুন। স্বাক্ষরিত নিশ্চিতকরণসহ অনুমোদন দল লেখে।'],
    approval: ['Internal and technical review, then the customer’s written approval.', 'ভেতরের ও technical review, তারপর গ্রাহকের লিখিত অনুমোদন।'],
  },
  quotation: {
    what: ['Share the approved quotation and follow up until the customer decides.', 'অনুমোদিত quotation পাঠিয়ে গ্রাহক সিদ্ধান্ত না নেওয়া পর্যন্ত follow-up করুন।'],
    why: ['A timely, friendly follow-up is what closes most deals.', 'সময়মতো ভদ্র follow-up-এই বেশিরভাগ deal হয়।'],
    say: ['“Have you had a chance to look at the quotation? Is there anything you would like us to explain or change?”', '“Quotation-টা দেখার সুযোগ পেয়েছেন? কিছু বুঝিয়ে বলা বা বদলানো দরকার?”'],
    collect: ['The decision, questions, and any change requested.', 'সিদ্ধান্ত, প্রশ্ন আর যে বদল চাওয়া হয়েছে।'],
    how: ['Record the conversation. If they want a change, ask Admin for a revised quotation. Never promise a discount yourself.', 'কথোপকথন লিখুন। বদল চাইলে Admin-এর কাছে সংশোধিত quotation চান। নিজে discount-এর প্রতিশ্রুতি দেবেন না।'],
    approval: ['Admin approves every price and discount.', 'প্রতিটি দাম ও discount Admin অনুমোদন করেন।'],
  },
  agreement: {
    what: ['Collect the signed agreement and record it.', 'স্বাক্ষরিত agreement নিয়ে লিখে রাখুন।'],
    why: ['Work starts only after a signed, approved agreement.', 'স্বাক্ষরিত ও অনুমোদিত agreement-এর পরেই কাজ শুরু হয়।'],
    say: ['“Here is the agreement based on the quotation you accepted. Please read it and sign where marked.”', '“আপনার গৃহীত quotation অনুযায়ী এই agreement। পড়ে চিহ্নিত জায়গায় স্বাক্ষর করুন।”'],
    collect: ['The signed agreement (photo or PDF), signatory name and date.', 'স্বাক্ষরিত agreement (ছবি বা PDF), স্বাক্ষরকারীর নাম ও তারিখ।'],
    how: ['Upload the signed copy and record it on the accepted quotation.', 'স্বাক্ষরিত কপি upload করে গৃহীত quotation-এ লিখুন।'],
    approval: ['Admin approves the agreement.', 'Admin agreement অনুমোদন করেন।'],
  },
  payment: {
    what: ['Remind the customer about invoices; Finance verifies payments.', 'গ্রাহককে invoice-এর কথা মনে করান; Finance payment যাচাই করে।'],
    why: ['Advance payment lets the project start on time.', 'Advance পেলে project সময়মতো শুরু হয়।'],
    say: ['“The invoice has been shared. Could you let me know when the payment will be made?”', '“Invoice পাঠানো হয়েছে। কবে payment করবেন জানাবেন?”'],
    collect: ['The promised payment date. NEVER OTPs, PINs or card numbers.', 'কবে টাকা দেবেন সেই তারিখ। OTP, PIN বা card নম্বর কখনো নয়।'],
    how: ['Record the conversation. Payments are marked verified only by Finance.', 'কথোপকথন লিখুন। Payment শুধু Finance যাচাই করে।'],
    approval: ['Finance records and verifies payments.', 'Finance payment লেখে ও যাচাই করে।'],
  },
  development: {
    what: ['Hand over to the project team, then keep the customer informed.', 'Project team-কে handover দিন, তারপর গ্রাহককে খবর দিন।'],
    why: ['A clean handover means the team builds exactly what was sold.', 'ঠিকঠাক handover হলে দল ঠিক যা বিক্রি হয়েছে তাই বানায়।'],
    say: ['“Your project has started. I will keep you updated, and you can reach me any time.”', '“আপনার project শুরু হয়েছে। আমি খবর দেব, যেকোনো সময় আমাকে পাবেন।”'],
    collect: ['New requests from the customer (they become change requests).', 'গ্রাহকের নতুন অনুরোধ (change request হবে)।'],
    how: ['Complete the handover checklist; check in every 1–2 weeks.', 'Handover checklist পূরণ করুন; প্রতি ১–২ সপ্তাহে খোঁজ নিন।'],
    approval: ['Handover is approved by Admin / Technical Lead.', 'Handover Admin / Technical Lead অনুমোদন করেন।'],
  },
  delivery: {
    what: ['Support the delivery and training.', 'Delivery ও training-এ সাহায্য করুন।'],
    why: ['Good training is the difference between a used system and a wasted one.', 'ভালো training-এ system ব্যবহার হয়, না হলে পড়ে থাকে।'],
    say: ['“Is everyone comfortable with the system? Shall we arrange more training?”', '“সবাই system-এ স্বচ্ছন্দ? আরও training-এর ব্যবস্থা করব?”'],
    collect: ['Training needs and feedback.', 'Training-এর প্রয়োজন ও মতামত।'],
    how: ['Delivery is recorded by the delivery team. Record your conversations.', 'Delivery দল delivery লেখে। আপনি কথোপকথন লিখুন।'],
    approval: ['Delivery acceptance is approved by Admin / PM.', 'Delivery গ্রহণ Admin / PM অনুমোদন করেন।'],
  },
  support: {
    what: ['Stay in touch after delivery and collect feedback.', 'Delivery-র পরেও যোগাযোগ রাখুন ও মতামত নিন।'],
    why: ['Happy customers bring referrals and new work.', 'খুশি গ্রাহক নতুন গ্রাহক ও নতুন কাজ আনেন।'],
    say: ['“How is everything working? Is there anything else we can help with?”', '“সব ঠিকঠাক চলছে? আর কিছুতে সাহায্য করতে পারি?”'],
    collect: ['Satisfaction, problems and new needs.', 'সন্তুষ্টি, সমস্যা আর নতুন চাহিদা।'],
    how: ['Record the conversation. Problems go to Support as tickets.', 'কথোপকথন লিখুন। সমস্যা ticket হিসেবে Support-এ যায়।'],
    approval: ['No approval needed.', 'অনুমোদন লাগে না।'],
  },
};

/* ---------------- Help & Learning ---------------- */
export interface Article { key: string; icon: string; title: L; intro: L; steps: L[]; script?: L; tip?: L }
export const HELP: Article[] = [
  { key: 'start_day', icon: 'sun', title: ['How to start your day', 'দিন কীভাবে শুরু করবেন'], intro: ['Home always shows the most important task first.', 'Home-এ সবসময় সবচেয়ে জরুরি কাজটি আগে দেখায়।'],
    steps: [['Open Home and read “Your next best action”.', 'Home খুলে “আপনার পরের সেরা কাজ” পড়ুন।'], ['Tap its button — the app opens exactly what you need.', 'তার button-এ চাপুন — app ঠিক যা দরকার তাই খুলবে।'], ['Then work through Today’s follow-ups and visits.', 'তারপর আজকের follow-up ও visit শেষ করুন।'], ['Before leaving a customer, always set the next follow-up date.', 'গ্রাহকের কাছ থেকে আসার আগে সবসময় পরের follow-up-এর তারিখ দিন।']] },
  { key: 'add_lead', icon: 'plus', title: ['How to add a lead', 'কীভাবে Lead যোগ করবেন'], intro: ['A lead is any business that might buy from us.', 'যে ব্যবসা আমাদের থেকে কিনতে পারে, সেটিই Lead।'],
    steps: [['Tap “Add lead” on Home or in My Customers.', 'Home বা “আমার গ্রাহক”-এ “Lead যোগ করুন” চাপুন।'], ['Enter the business name, phone, category and city.', 'ব্যবসার নাম, phone, বিভাগ আর শহর লিখুন।'], ['Choose a follow-up date so you are reminded.', 'মনে করানোর জন্য follow-up-এর তারিখ দিন।'], ['If the app warns it may already exist, check before adding.', 'আগে থেকে থাকতে পারে বলে সতর্ক করলে যোগ করার আগে দেখে নিন।']] },
  { key: 'visit', icon: 'map', title: ['How to complete a visit', 'কীভাবে visit সম্পূর্ণ করবেন'], intro: ['The guided visit shows what to ask on every screen.', 'Guided visit প্রতিটি screen-এ কী জিজ্ঞাসা করবেন দেখায়।'],
    steps: [['Open the customer and tap “Start customer visit”.', 'গ্রাহক খুলে “Customer visit শুরু করুন” চাপুন।'], ['Follow each step. Read “What to ask” aloud if it helps.', 'প্রতিটি ধাপ অনুসরণ করুন। দরকার হলে “কী জিজ্ঞাসা করবেন” পড়ে শোনান।'], ['Tap “Complete step”. If something is missing, the app tells you what.', '“ধাপ সম্পূর্ণ” চাপুন। কিছু বাকি থাকলে app জানিয়ে দেবে।'], ['Answers are saved on the server — you can stop and continue later, even on another phone.', 'উত্তর server-এ save হয় — থেমে পরে, অন্য phone-এও চালিয়ে যেতে পারবেন।'], ['Submit on the last step.', 'শেষ ধাপে জমা দিন।']] },
  { key: 'requirements', icon: 'list', title: ['How to collect requirements', 'কীভাবে চাহিদা সংগ্রহ করবেন'], intro: ['Write what the customer needs in their words — not what you think they need.', 'গ্রাহকের চাহিদা তাঁর ভাষায় লিখুন — আপনি যা ভাবছেন তা নয়।'],
    steps: [['Ask about problems first, then about solutions.', 'আগে সমস্যা, তারপর সমাধান নিয়ে জিজ্ঞাসা করুন।'], ['For each module ask: now, later, or not needed?', 'প্রতিটি module-এর জন্য জিজ্ঞাসা করুন: এখন, পরে, নাকি লাগবে না?'], ['For special requests, write what the customer will be able to do.', 'বিশেষ চাহিদায় লিখুন গ্রাহক কী করতে পারবেন।'], ['Never promise a price or a date.', 'দাম বা তারিখের প্রতিশ্রুতি দেবেন না।']] },
  { key: 'interested', icon: 'star', title: ['How to handle an interested customer', 'আগ্রহী গ্রাহককে কীভাবে সামলাবেন'], intro: ['Interest is the moment to book the next step.', 'আগ্রহ দেখালেই পরের ধাপ ঠিক করুন।'],
    steps: [['Record the conversation with outcome “Interested”.', '“আগ্রহী” ফলাফলসহ কথোপকথন লিখুন।'], ['Book a visit date as a follow-up.', 'Visit-এর তারিখ follow-up হিসেবে দিন।'], ['Tell them what will happen next.', 'এরপর কী হবে জানিয়ে দিন।']],
    script: ['“Thank you! I will visit on {date} to understand your work in detail. It takes about 30 minutes.”', '“ধন্যবাদ! {date} তারিখে আপনার কাজ বিস্তারিত বুঝতে আসব। প্রায় ৩০ মিনিট লাগবে।”'] },
  { key: 'more_time', icon: 'clock', title: ['When a customer needs more time', 'গ্রাহক সময় চাইলে'], intro: ['Respect their time — and always agree a date.', 'তাঁর সময়কে সম্মান করুন — কিন্তু সবসময় একটা তারিখ ঠিক করুন।'],
    steps: [['Ask what they need to decide (price, partner, budget).', 'সিদ্ধান্তের জন্য কী দরকার জিজ্ঞাসা করুন (দাম, partner, বাজেট)।'], ['Agree a specific day to call back.', 'আবার call-এর নির্দিষ্ট দিন ঠিক করুন।'], ['Record the conversation with outcome “Call back later” and the date.', '“পরে call করুন” ফলাফল ও তারিখসহ কথোপকথন লিখুন।']],
    script: ['“No problem at all. Shall I call you on Thursday afternoon?”', '“কোনো অসুবিধা নেই। বৃহস্পতিবার বিকেলে call করব?”'] },
  { key: 'proposal_followup', icon: 'send', title: ['How to follow up on a proposal', 'Proposal-এর follow-up কীভাবে করবেন'], intro: ['Follow up 2–3 days after the customer receives it.', 'গ্রাহক পাওয়ার ২–৩ দিন পরে follow-up করুন।'],
    steps: [['Ask whether they had a chance to read it.', 'পড়ার সুযোগ পেয়েছেন কিনা জিজ্ঞাসা করুন।'], ['Answer questions; note any change they want.', 'প্রশ্নের উত্তর দিন; কোনো বদল চাইলে লিখুন।'], ['Record the conversation and set the next date.', 'কথোপকথন লিখে পরের তারিখ দিন।']] },
  { key: 'objections', icon: 'chat', title: ['How to handle objections', 'আপত্তি কীভাবে সামলাবেন'], intro: ['Listen fully, agree with the feeling, then answer with facts.', 'পুরো কথা শুনুন, অনুভূতির সঙ্গে একমত হন, তারপর তথ্য দিয়ে উত্তর দিন।'],
    steps: [['Do not argue or interrupt.', 'তর্ক করবেন না, মাঝপথে থামাবেন না।'], ['Use the suggested replies in the visit’s “Sales playbook”.', 'Visit-এর “Sales playbook”-এ দেওয়া উত্তর ব্যবহার করুন।'], ['If you do not know the answer, say you will find out — then ask Admin.', 'উত্তর না জানলে বলুন জেনে জানাবেন — তারপর Admin-কে জিজ্ঞাসা করুন।']] },
  { key: 'admin_approval', icon: 'shield', title: ['How to request Admin approval or help', 'কীভাবে Admin-এর অনুমোদন বা সাহায্য চাইবেন'], intro: ['Some decisions belong to Admin: prices, discounts, payments and status changes.', 'কিছু সিদ্ধান্ত Admin-এর: দাম, discount, payment ও status বদল।'],
    steps: [['Open the customer and tap “Ask Admin for help”.', 'গ্রাহক খুলে “Admin-এর সাহায্য চান” চাপুন।'], ['Write clearly what you need and why.', 'কী দরকার আর কেন, স্পষ্ট লিখুন।'], ['Admin is notified; the request is saved in the customer’s timeline.', 'Admin notification পাবেন; অনুরোধ গ্রাহকের timeline-এ থাকবে।']] },
  { key: 'handover', icon: 'box', title: ['How to complete a sales handover', 'Sales handover কীভাবে করবেন'], intro: ['After the agreement is approved, the project team takes over the building work.', 'Agreement অনুমোদনের পরে project team কাজ শুরু করে।'],
    steps: [['Make sure the CRD, quotation and agreement are all approved.', 'CRD, quotation ও agreement সব অনুমোদিত কিনা দেখুন।'], ['Open the customer in the Admin Panel and create the project.', 'Admin Panel-এ গ্রাহক খুলে project তৈরি করুন।'], ['Tick every item on the handover checklist honestly.', 'Handover checklist-এর প্রতিটি item সততার সঙ্গে tick করুন।']] },
  { key: 'project', icon: 'chart', title: ['How to track project progress', 'Project-এর অগ্রগতি কীভাবে দেখবেন'], intro: ['Every customer’s workspace has a Project tab.', 'প্রতিটি গ্রাহকের workspace-এ Project tab আছে।'],
    steps: [['Open the customer → Project.', 'গ্রাহক খুলুন → Project।'], ['See the stage and completed milestones.', 'ধাপ ও শেষ হওয়া milestone দেখুন।'], ['Share updates with the customer when they ask.', 'গ্রাহক জিজ্ঞাসা করলে খবর দিন।']] },
  { key: 'questions', icon: 'help', title: ['How to answer customer questions', 'গ্রাহকের প্রশ্নের উত্তর কীভাবে দেবেন'], intro: ['Be honest. It is fine to say “I will check and get back to you.”', 'সৎ থাকুন। “দেখে জানাচ্ছি” বলা একদম ঠিক।'],
    steps: [['Price → “Our team sends a written quotation.”', 'দাম → “আমাদের দল লিখিত quotation পাঠাবে।”'], ['Delivery date → “The project team confirms after approval.”', 'Delivery-র তারিখ → “অনুমোদনের পরে project team জানাবে।”'], ['Technical doubt → note it and ask the team.', 'Technical প্রশ্ন → লিখে রেখে দলকে জিজ্ঞাসা করুন।']] },
];
