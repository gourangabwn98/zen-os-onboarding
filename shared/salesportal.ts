/**
 * The 10-step guided customer visit used by the Salesman Portal.
 * Shared by the server (validation, progress) and the portal (screens, guidance), so both always agree.
 * Visit answers are stored in the existing visits.data JSON; portal-only answers live under data.portal.
 */
import { ALL_DISCOVERY_FIELDS, discoveryFields, isFood } from './playbook';
import { CUSTOMER_FIELDS, CUSTOM_REQ_FIELDS, MODULE_FIELDS, PRINTER_FIELDS, VISIT_SECTIONS, validate, type Field, type L, type Opt, type VisitData } from './core';

export const STEP_KEYS = ['intro', 'business', 'problems', 'tech', 'modules', 'printers', 'android', 'custom', 'confirm', 'submit'] as const;
export type StepKey = (typeof STEP_KEYS)[number];
/** Steps that hold answers. "submit" is completed only by submitting the visit. */
export const DATA_STEPS = STEP_KEYS.filter((k) => k !== 'submit');

export const STEP_STATUS: Opt[] = [
  ['not_started', ['Not Started', 'শুরু হয়নি']], ['in_progress', ['In Progress', 'চলছে']],
  ['completed', ['Completed', 'সম্পূর্ণ']], ['needs_attention', ['Needs Attention', 'মনোযোগ দরকার']],
];
export type StepStatus = 'not_started' | 'in_progress' | 'completed' | 'needs_attention';
export interface StepState { status: StepStatus; updated_at?: string; completed_at?: string | null; note?: string | null }
export type Steps = Partial<Record<StepKey, StepState>>;

export const REVIEW_STATUS: Opt[] = [
  ['not_submitted', ['Not submitted', 'জমা হয়নি']], ['pending', ['Waiting for review', 'Review-এর অপেক্ষায়']], ['approved', ['Approved', 'অনুমোদিত']],
  ['rejected', ['Rejected', 'বাতিল']], ['correction_requested', ['Correction requested', 'সংশোধন চাওয়া হয়েছে']],
];

/** Overall progress from the persisted step states only. */
export function progress(steps: Steps | null | undefined) {
  const done = STEP_KEYS.filter((k) => steps?.[k]?.status === 'completed').length;
  return { done, total: STEP_KEYS.length, percent: Math.round((done / STEP_KEYS.length) * 100) };
}
export const stepStatus = (steps: Steps | null | undefined, k: StepKey): StepStatus => steps?.[k]?.status ?? 'not_started';

/* ---------- portal-only answers (stored under data.portal) ---------- */
const yes = (key: string, en: string, bn: string): Field => ({ key, label: [en, bn], type: 'select', options: [['yes', ['Yes', 'হ্যাঁ']]] });
const txt = (key: string, en: string, bn: string, type: Field['type'] = 'text'): Field => ({ key, label: [en, bn], type });

export const INTRO_CHECKS: Field[] = [
  yes('introduced', 'Introduced Zen OS', 'Zen OS-এর পরিচয় দিয়েছি'),
  yes('services', 'Explained company services', 'কোম্পানির service বুঝিয়েছি'),
  yes('decision_maker', 'Identified the decision maker', 'কে সিদ্ধান্ত নেন জেনেছি'),
  yes('contacts', 'Collected contact details', 'যোগাযোগের তথ্য নিয়েছি'),
];
export const PROBLEM_OPTIONS: Field[] = [
  yes('billing', 'Billing problems', 'Bill করার সমস্যা'), yes('kitchen', 'Kitchen communication problems', 'Kitchen-এ খবর পৌঁছানোর সমস্যা'),
  yes('orders', 'Order management problems', 'Order সামলানোর সমস্যা'), yes('inventory', 'Inventory problems', 'Inventory-র সমস্যা'),
  yes('staff', 'Staff management problems', 'Staff সামলানোর সমস্যা'), yes('reporting', 'Reporting problems', 'হিসাব / report-এর সমস্যা'),
  yes('delivery', 'Delivery management problems', 'Delivery সামলানোর সমস্যা'), yes('experience', 'Customer experience problems', 'গ্রাহক অভিজ্ঞতার সমস্যা'),
  yes('other', 'Other', 'অন্যান্য'),
];
export const PROBLEM_TEXT: Field[] = [txt('other_text', 'Describe the other problem', 'অন্য সমস্যাটি লিখুন'), txt('notes', 'Customer’s own explanation', 'গ্রাহক নিজে যা বললেন', 'textarea')];
export const CUSTOM_EXTRA: Field[] = [yes('none', 'The customer has no additional requirements', 'গ্রাহকের আর কোনো চাহিদা নেই')];
export const CONFIRM_FIELDS: Field[] = [
  yes('reviewed', 'I went through this summary with the customer', 'এই সারাংশ গ্রাহকের সঙ্গে মিলিয়ে দেখেছি'),
  txt('missing', 'Information still missing', 'যে তথ্য এখনো বাকি', 'textarea'),
  txt('feedback', 'Customer feedback on the summary', 'সারাংশ নিয়ে গ্রাহকের মতামত', 'textarea'),
  txt('next_action', 'Next action', 'পরের কাজ'),
];
/** Every key the server keeps under data.portal. */
export const PORTAL_PARTS: Record<string, Field[]> = { intro: INTRO_CHECKS, problems: [...PROBLEM_OPTIONS, ...PROBLEM_TEXT], custom_extra: CUSTOM_EXTRA, confirm: CONFIRM_FIELDS, discovery: ALL_DISCOVERY_FIELDS };

/* ---------- which visit fields belong to which step ---------- */
const section = (k: string) => VISIT_SECTIONS.find((s) => s.key === k)!.fields;
const only = (fields: Field[], keys: string[]) => keys.map((k) => fields.find((f) => f.key === k)!);
export const INTRO_CUSTOMER_KEYS = ['restaurant_name', 'owner_name', 'contact_person', 'phone', 'email', 'address', 'city', 'maps_url', 'business_category', 'business_type', 'outlets'];
export const INTRO_CUSTOMER_FIELDS = only(CUSTOMER_FIELDS, INTRO_CUSTOMER_KEYS);
export const INTRO_VISIT_FIELDS = only(section('info'), ['visit_at', 'visit_type', 'purpose']);
export const BUSINESS_FIELDS = only(section('profile'), ['category', 'outlets', 'tables', 'daily_orders', 'peak_hours', 'dine_in', 'takeaway', 'online_orders', 'home_delivery', 'order_method', 'billing_method', 'kitchen_comm', 'inventory_process', 'staff_process', 'difficulties']);
export const TECH_FIELDS = section('tech');
export const PRINTING_FIELDS = section('printing');
export const ANDROID_FIELDS = section('android');
export const CONFIRM_VISIT_FIELDS = only(section('info'), ['result', 'next_followup', 'notes', 'concerns']);

/** For each step: the visit-data paths it may write. Anything else in a step save is ignored. */
export const STEP_PARTS: Record<Exclude<StepKey, 'submit'>, { info?: string[]; sections?: string[]; portal?: string[]; lists?: ('printers' | 'custom' | 'modules')[] }> = {
  intro: { info: ['visit_at', 'visit_type', 'purpose'], portal: ['intro'] },
  business: { sections: ['profile'], portal: ['discovery'] },
  problems: { portal: ['problems'] },
  tech: { sections: ['tech'] },
  modules: { lists: ['modules'] },
  printers: { sections: ['printing'], lists: ['printers'] },
  android: { sections: ['android'] },
  custom: { lists: ['custom'], portal: ['custom_extra'] },
  confirm: { info: ['result', 'next_followup', 'notes', 'concerns'], portal: ['confirm'] },
};

export interface StepProblem { field: string; index?: number | string; label: L; problem: string }
export type PortalData = VisitData & { portal?: Record<string, Record<string, unknown>> };

/** What still stops a step from being completed. Empty means it can be completed. */
export function stepProblems(key: StepKey, d: PortalData, customer?: Record<string, unknown>): StepProblem[] {
  const out: StepProblem[] = [];
  const add = (fields: readonly Field[], data: Record<string, unknown> | undefined, index?: number | string) => {
    for (const [k, problem] of Object.entries(validate(fields, data ?? {}).errors)) out.push({ field: k, index, problem, label: fields.find((x) => x.key === k)!.label });
  };
  const need = (field: string, label: L, ok: boolean) => { if (!ok) out.push({ field, problem: 'required', label }); };
  const p = d.portal ?? {};
  switch (key) {
    case 'intro':
      add(INTRO_CUSTOMER_FIELDS.map((f) => (['restaurant_name', 'phone', 'city'].includes(f.key) ? { ...f, required: true } : f)), customer);
      add(INTRO_VISIT_FIELDS, d.info);
      need('introduced', INTRO_CHECKS[0].label, p.intro?.introduced === 'yes');
      need('contacts', INTRO_CHECKS[3].label, p.intro?.contacts === 'yes');
      break;
    case 'business': {
      // Restaurant (or not recorded) keeps the original questions; other categories answer their own discovery questions.
      const kind = (d.profile as any)?.business_kind;
      add(BUSINESS_FIELDS, d.profile);
      add(discoveryFields(kind), p.discovery as Record<string, unknown> | undefined);
      break;
    }
    case 'problems': {
      const chosen = PROBLEM_OPTIONS.filter((o) => p.problems?.[o.key] === 'yes');
      need('problems', ['Select at least one problem, or explain in the notes', 'অন্তত একটি সমস্যা বেছে নিন, বা নোটে লিখুন'], chosen.length > 0 || !!String(p.problems?.notes ?? '').trim());
      if (p.problems?.other === 'yes') need('other_text', PROBLEM_TEXT[0].label, !!String(p.problems?.other_text ?? '').trim());
      break;
    }
    case 'tech': add(TECH_FIELDS, d.tech); break;
    case 'modules': {
      const chosen = Object.entries(d.modules ?? {}).filter(([, m]) => m?.need);
      // Zen OS modules are restaurant modules: required for food businesses, optional for every other category.
      if (isFood((d.profile as any)?.business_kind)) need('modules', ['Decide Required / Not Required / Future for at least one module', 'অন্তত একটি module-এ লাগবে / লাগবে না / ভবিষ্যতে বেছে নিন'], chosen.length > 0);
      for (const [k, m] of chosen) add(MODULE_FIELDS, m, k);
      break;
    }
    case 'printers': {
      add(PRINTING_FIELDS, d.printing);
      const count = Number(d.printing?.printer_count ?? 0);
      const list = d.printers ?? [];
      if (count > 0 && list.length < count) out.push({ field: 'printers', problem: 'required', label: [`Add a record for each of the ${count} printers`, `${count}টি printer-এর প্রতিটির তথ্য যোগ করুন`] });
      list.forEach((x, i) => add(PRINTER_FIELDS, x, i));
      break;
    }
    case 'android': add(ANDROID_FIELDS, d.android); break;
    case 'custom': {
      const list = d.custom ?? [];
      need('custom', ['Add a requirement, or tick “no additional requirements”', 'একটি চাহিদা যোগ করুন, অথবা “আর কোনো চাহিদা নেই” বেছে নিন'], list.length > 0 || p.custom_extra?.none === 'yes');
      list.forEach((x, i) => add(CUSTOM_REQ_FIELDS, x, i));
      break;
    }
    case 'confirm':
      add(CONFIRM_VISIT_FIELDS, d.info);
      need('reviewed', CONFIRM_FIELDS[0].label, p.confirm?.reviewed === 'yes');
      need('next_action', CONFIRM_FIELDS[3].label, !!String(p.confirm?.next_action ?? '').trim());
      break;
    case 'submit': break;
  }
  return out;
}

/* ---------- guidance shown on every step ---------- */
export interface Guide { title: L; what: L; why: L; ask: L; enter: L; check: L }
export const GUIDES: Record<StepKey, Guide> = {
  intro: {
    title: ['Customer Introduction', 'গ্রাহকের সঙ্গে পরিচয়'],
    what: ['Introduce yourself and Zen OS, and find out who runs the restaurant.', 'নিজের ও Zen OS-এর পরিচয় দিন, আর restaurant কে চালান তা জানুন।'],
    why: ['Every later step depends on talking to the right person and being able to reach them again.', 'পরের সব ধাপ নির্ভর করে সঠিক মানুষের সঙ্গে কথা বলা আর পরে আবার যোগাযোগ করতে পারার উপর।'],
    ask: ['“Who decides about new systems here?” · “What is the best number to reach you?”', '“এখানে নতুন system নিয়ে কে সিদ্ধান্ত নেন?” · “কোন নম্বরে আপনাকে পাওয়া যাবে?”'],
    enter: ['Restaurant name, owner, contact person, phone, email, address, location, business type and outlets.', 'Restaurant-এর নাম, মালিক, যোগাযোগের ব্যক্তি, phone, email, ঠিকানা, location, ব্যবসার ধরন ও outlet সংখ্যা।'],
    check: ['Phone number is correct (read it back). You introduced Zen OS and collected contact details.', 'Phone নম্বর ঠিক আছে (পড়ে শোনান)। Zen OS-এর পরিচয় দিয়েছেন ও যোগাযোগের তথ্য নিয়েছেন।'],
  },
  business: {
    title: ['Understand the Business', 'ব্যবসা বোঝা'],
    what: ['Learn how the restaurant works today, from order to bill.', 'Order থেকে bill পর্যন্ত restaurant এখন কীভাবে চলে তা জানুন।'],
    why: ['The size and type of service decide which modules and how many devices they need.', 'ব্যবসার আকার ও ধরন দেখে ঠিক হয় কোন module আর কয়টি device লাগবে।'],
    ask: ['“How many tables?” · “About how many orders a day?” · “Do you do takeaway, online orders or delivery?” · “How do you make bills now?”', '“কয়টি table?” · “দিনে আনুমানিক কত order?” · “Takeaway, online order বা delivery করেন?” · “এখন bill কীভাবে করেন?”'],
    enter: ['Tables, daily orders, service types, current billing and kitchen workflow, and the main difficulties.', 'Table, দৈনিক order, কোন কোন service, এখনকার billing ও kitchen-এর নিয়ম, আর প্রধান সমস্যা।'],
    check: ['Dine-in, takeaway, online and delivery are each answered. The main difficulty is in the customer’s words.', 'বসে খাওয়া, takeaway, online ও delivery প্রত্যেকটির উত্তর আছে। প্রধান সমস্যা গ্রাহকের ভাষায় লেখা।'],
  },
  problems: {
    title: ['Identify Customer Problems', 'গ্রাহকের সমস্যা চিহ্নিত করা'],
    what: ['Find out what goes wrong today.', 'এখন কোথায় কোথায় সমস্যা হয় তা জানুন।'],
    why: ['We sell solutions to real problems. Each problem points to a module that can fix it.', 'আমরা আসল সমস্যার সমাধান দিই। প্রতিটি সমস্যা থেকে বোঝা যায় কোন module কাজে লাগবে।'],
    ask: ['“What causes the most trouble on a busy day?” · “Do orders ever get lost or delayed?”', '“ব্যস্ত দিনে সবচেয়ে বেশি ঝামেলা কোথায় হয়?” · “Order কি হারিয়ে যায় বা দেরি হয়?”'],
    enter: ['Tick every problem the customer mentions and write their explanation.', 'গ্রাহক যে সমস্যাগুলোর কথা বলেন সব বেছে নিন, আর তাঁর ব্যাখ্যা লিখুন।'],
    check: ['At least one problem is selected or explained. Do not suggest problems the customer did not mention.', 'অন্তত একটি সমস্যা বাছা বা লেখা আছে। গ্রাহক যা বলেননি তা নিজে থেকে যোগ করবেন না।'],
  },
  tech: {
    title: ['Technology and Device Assessment', 'প্রযুক্তি ও device যাচাই'],
    what: ['Record what devices and internet the restaurant really has.', 'Restaurant-এ আসলে কী device ও internet আছে তা লিখুন।'],
    why: ['Our technical team plans the setup from this. A desktop is NOT required — just record what exists.', 'এর থেকেই technical team setup ঠিক করে। Desktop থাকতেই হবে এমন নয় — যা আছে শুধু তাই লিখুন।'],
    ask: ['“Which computers or phones do you use at the counter?” · “Is there Wi-Fi? Does the internet often drop?”', '“Counter-এ কোন computer বা phone ব্যবহার করেন?” · “Wi-Fi আছে? Internet কি প্রায়ই চলে যায়?”'],
    enter: ['Desktop / laptop / Android phones, how many, their specifications, Wi-Fi, internet stability and local network. Add photos if useful.', 'Desktop / laptop / Android phone, কয়টি, কী specification, Wi-Fi, internet কেমন আর local network। দরকার হলে ছবি দিন।'],
    check: ['Desktop, laptop, Android and stable internet are each answered (“Not sure” is allowed).', 'Desktop, laptop, Android ও internet প্রত্যেকটির উত্তর আছে (“নিশ্চিত নই” চলবে)।'],
  },
  modules: {
    title: ['Zen OS Module Selection', 'Zen OS module বাছাই'],
    what: ['Go through the modules and record what the customer needs.', 'Module-গুলো দেখে গ্রাহকের কী লাগবে তা লিখুন।'],
    why: ['This becomes the requirement list that the technical team checks and the quotation is built from.', 'এটিই চাহিদার তালিকা হবে — technical team যাচাই করবে আর এর থেকেই quotation তৈরি হবে।'],
    ask: ['For each relevant module: “Would this help you now, later, or not at all?”', 'প্রতিটি দরকারি module-এর জন্য: “এটি কি এখন লাগবে, পরে লাগবে, নাকি লাগবে না?”'],
    enter: ['Required / Not Required / Future, a priority, and the customer’s notes.', 'লাগবে / লাগবে না / ভবিষ্যতে, গুরুত্ব, আর গ্রাহকের কথা।'],
    check: ['Every “Required” or “Future” module has a priority. Do not promise prices or delivery dates.', 'প্রতিটি “লাগবে” বা “ভবিষ্যতে” module-এ গুরুত্ব দেওয়া আছে। দাম বা delivery-র তারিখের প্রতিশ্রুতি দেবেন না।'],
  },
  printers: {
    title: ['Printer Assessment', 'Printer যাচাই'],
    what: ['Record every printer: what it prints, the exact model and how it connects.', 'প্রতিটি printer লিখুন: কী print করে, সঠিক model আর কীভাবে যুক্ত।'],
    why: ['Printer models differ a lot. The technical team must test each one before anything is promised.', 'Printer model অনেক রকম। কিছু প্রতিশ্রুতি দেওয়ার আগে technical team প্রত্যেকটি test করবে।'],
    ask: ['“How many printers do you use, and for what?” · “Can I see the model label?”', '“কয়টি printer ব্যবহার করেন, কী কাজে?” · “Model-এর label-টা দেখতে পারি?”'],
    enter: ['Count, brand, exact model, USB/LAN/Wi-Fi/Bluetooth, 58/80 mm, kitchen/counter/bill use, KOT and reprint needs. Photograph the model label.', 'সংখ্যা, brand, সঠিক model, USB/LAN/Wi-Fi/Bluetooth, 58/80 mm, kitchen/counter/bill, KOT ও আবার print-এর দরকার। Model label-এর ছবি তুলুন।'],
    check: ['One record per printer. Write “unknown” if the model is not visible. Compatibility stays “Pending Technical Validation”.', 'প্রতি printer-এ একটি record। Model দেখা না গেলে “unknown” লিখুন। Compatibility “Technical যাচাই বাকি” থাকবে।'],
  },
  android: {
    title: ['Android Phone Printing', 'Android phone থেকে printing'],
    what: ['Find out whether they want to print from Android phones, and which phone would be the Admin device.', 'Android phone থেকে print চান কিনা, আর কোন phone Admin device হবে তা জানুন।'],
    why: ['Planned design: ONE Admin Android phone acts as the printer server. Waiter phones never print or claim print jobs. This is not yet confirmed for production.', 'পরিকল্পনা: শুধু একটি Admin Android phone printer server হবে। Waiter-এর phone কখনো print করে না বা print job নেয় না। এটি এখনো production-এর জন্য নিশ্চিত নয়।'],
    ask: ['“Do you want bills or KOT printed from a phone?” · “Which phone stays at the counter all day?”', '“Phone থেকে bill বা KOT print চান?” · “কোন phone সারাদিন counter-এ থাকে?”'],
    enter: ['Admin device, brand and model, Android version, which printer gets KOT and bills, and USB OTG / LAN / Wi-Fi / Bluetooth needs.', 'Admin device, brand ও model, Android version, KOT আর bill কোন printer-এ যাবে, USB OTG / LAN / Wi-Fi / Bluetooth লাগবে কিনা।'],
    check: ['Never promise that printing will work. Say the technical team will test it first.', 'Printing চলবে এমন প্রতিশ্রুতি দেবেন না। বলুন technical team আগে test করবে।'],
  },
  custom: {
    title: ['Additional Requirements', 'অতিরিক্ত চাহিদা'],
    what: ['Write down anything the customer wants that the modules did not cover.', 'Module-এ যা নেই কিন্তু গ্রাহক চান, তা লিখে রাখুন।'],
    why: ['Special requests change cost and time. They must be written clearly so they can be assessed.', 'বিশেষ চাহিদায় খরচ ও সময় বদলায়। পরিষ্কার লেখা থাকলে তবেই যাচাই করা যায়।'],
    ask: ['“Is there anything else you wish your system could do?”', '“আপনার system আর কী করতে পারলে ভালো হয়?”'],
    enter: ['For each: title, description, business reason, priority, expected result and customer notes. Add a photo or file if helpful.', 'প্রতিটির জন্য: শিরোনাম, বিবরণ, ব্যবসায়িক কারণ, গুরুত্ব, প্রত্যাশিত ফলাফল ও গ্রাহকের কথা। দরকারে ছবি বা file দিন।'],
    check: ['Each requirement says what the customer will be able to do. If there is nothing extra, tick “no additional requirements”.', 'প্রতিটি চাহিদায় লেখা আছে গ্রাহক কী করতে পারবেন। কিছু না থাকলে “আর কোনো চাহিদা নেই” বেছে নিন।'],
  },
  confirm: {
    title: ['Customer Confirmation', 'গ্রাহকের সঙ্গে মিলিয়ে দেখা'],
    what: ['Read the summary with the customer and agree the next step.', 'গ্রাহকের সঙ্গে সারাংশ পড়ুন আর পরের ধাপ ঠিক করুন।'],
    why: ['Mistakes found now are cheap to fix. This is a review, not a signed approval — the customer approves formally later in the CRD.', 'এখন ভুল ধরা পড়লে ঠিক করা সহজ। এটি শুধু মিলিয়ে দেখা, স্বাক্ষরিত অনুমোদন নয় — গ্রাহক পরে CRD-তে আনুষ্ঠানিক অনুমোদন দেবেন।'],
    ask: ['“Is anything here wrong or missing?” · “When can we talk again?”', '“এখানে কিছু ভুল বা বাদ আছে?” · “আবার কবে কথা বলা যাবে?”'],
    enter: ['Visit result, meeting notes, concerns, missing information, customer feedback, next action and follow-up date.', 'Visit-এর ফলাফল, আলোচনার নোট, উদ্বেগ, বাকি তথ্য, গ্রাহকের মতামত, পরের কাজ ও follow-up-এর তারিখ।'],
    check: ['You reviewed the summary with the customer. A follow-up date is set if the result needs one.', 'গ্রাহকের সঙ্গে সারাংশ মিলিয়েছেন। ফলাফল অনুযায়ী দরকার হলে follow-up-এর তারিখ দেওয়া আছে।'],
  },
  submit: {
    title: ['Submit Visit', 'Visit জমা দিন'],
    what: ['Check that every step is complete, then submit.', 'সব ধাপ সম্পূর্ণ কিনা দেখে জমা দিন।'],
    why: ['Submitting sends the visit to management and pre-sales for review, and creates the follow-up.', 'জমা দিলে visit management ও pre-sales-এর কাছে review-র জন্য যায়, আর follow-up তৈরি হয়।'],
    ask: ['Nothing to ask the customer now.', 'এখন গ্রাহককে কিছু জিজ্ঞাসা করার নেই।'],
    enter: ['Nothing new. Fix any step marked “Needs Attention”.', 'নতুন কিছু নয়। “মনোযোগ দরকার” লেখা ধাপগুলো ঠিক করুন।'],
    check: ['All nine steps show “Completed”.', 'নয়টি ধাপেই “সম্পূর্ণ” দেখাচ্ছে।'],
  },
};
