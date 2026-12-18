/**
 * Customer lifecycle for the Salesman Portal: the journey a customer takes from lead to after-sales support,
 * and the single "next best action" for the salesperson.
 *
 * This file is PURE (no database): the server builds a Snapshot from real records and calls journey() / nextAction().
 * It does not replace the 16-stage business workflow (server/workflow.ts, shared/workflow.json) — that stays the
 * official process map. This layer answers a different question: "what should the salesperson do now, and why?"
 * Every rule reads persisted record statuses only; nothing here changes data.
 */
import type { L } from './core';

export { BUSINESS_CATEGORIES, INTERESTED_SERVICES } from './core';

/* ---------------- snapshot built by the server from real records ---------------- */
export interface Snapshot {
  today: string; // YYYY-MM-DD (India)
  customer: { id: number; name: string; status: string; is_customer: boolean; cycle: number; assigned_to: number | null };
  /** The salesperson's own draft visit for the current cycle. */
  myDraft?: { id: number; percent: number; review_status: string } | null;
  /** Latest submitted visit for the current cycle. */
  lastVisit?: { id: number; review_status: string; submitted_at: string | null; reference: string | null } | null;
  visitsSubmitted: number;
  /** A call, meeting, message or email was recorded, or the status moved past "new". */
  contacted: boolean;
  /** Open follow-ups, earliest first. */
  followups: { id: number; due_date: string; note: string | null }[];
  crd?: { id: number; status: string; version: number } | null;
  quote?: { id: number; number: string; status: string; sent_at: string | null } | null;
  agreement?: { id: number; status: string } | null;
  project?: { id: number; code: string; stage: string } | null;
  invoices: { issued: number; outstanding: boolean; paid: boolean };
  openTickets: number;
  feedback: number;
}

/* ---------------- journey ---------------- */
export const STAGE_KEYS = ['lead', 'contact', 'visit', 'requirements', 'proposal', 'quotation', 'agreement', 'payment', 'development', 'delivery', 'support'] as const;
export type StageKey = (typeof STAGE_KEYS)[number];
export type StageState = 'done' | 'current' | 'waiting_admin' | 'waiting_customer' | 'waiting_team' | 'pending' | 'closed';
export type Owner = 'me' | 'admin' | 'customer' | 'team';

export const STAGE_TITLES: Record<StageKey, L> = {
  lead: ['Lead', 'Lead'], contact: ['Contact', 'যোগাযোগ'], visit: ['Visit', 'Visit'], requirements: ['Requirements', 'চাহিদা'],
  proposal: ['Proposal (CRD)', 'Proposal (CRD)'], quotation: ['Quotation', 'Quotation'], agreement: ['Agreement', 'Agreement'],
  payment: ['Payment', 'Payment'], development: ['Development', 'Development'], delivery: ['Delivery', 'Delivery'], support: ['Support', 'Support'],
};
export const STAGE_STATE_LABEL: Record<StageState, L> = {
  done: ['Completed', 'সম্পূর্ণ'], current: ['Your turn', 'আপনার কাজ'], waiting_admin: ['Waiting for Admin', 'Admin-এর অপেক্ষায়'],
  waiting_customer: ['Waiting for customer', 'গ্রাহকের অপেক্ষায়'], waiting_team: ['With the team', 'দলের কাছে'], pending: ['Not started', 'শুরু হয়নি'], closed: ['Closed', 'বন্ধ'],
};
const PROJECT_ORDER = ['not_started', 'planning', 'development', 'internal_testing', 'customer_demo', 'customer_review', 'revision', 'approved', 'ready_for_deployment', 'delivered'];

export interface JourneyStage { key: StageKey; state: StageState; done: boolean }
export interface Journey { stages: JourneyStage[]; current: StageKey; percent: number }

/** Which lifecycle stages are complete, from record statuses only. */
export function stageDone(s: Snapshot): Record<StageKey, boolean> {
  const crd = s.crd?.status;
  const projectAt = s.project ? PROJECT_ORDER.indexOf(s.project.stage) : -1;
  const delivered = s.project?.stage === 'delivered';
  return {
    lead: true,
    contact: s.contacted || s.customer.status !== 'new' || s.visitsSubmitted > 0,
    visit: s.visitsSubmitted > 0,
    requirements: s.lastVisit?.review_status === 'approved' || !!crd,
    proposal: crd === 'approved',
    quotation: s.quote?.status === 'accepted',
    agreement: s.agreement?.status === 'accepted',
    payment: s.invoices.paid,
    development: projectAt >= PROJECT_ORDER.indexOf('approved'),
    delivery: delivered,
    support: delivered && s.feedback > 0,
  };
}

/* ---------------- next best action ---------------- */
export const TASK_CATEGORIES = ['today', 'visits', 'requirements', 'admin_review', 'customer_approval', 'proposal', 'quotation', 'agreement', 'payment', 'delivery', 'support'] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];
export const TASK_CATEGORY_LABEL: Record<TaskCategory, L> = {
  today: ['Today’s tasks', 'আজকের কাজ'], visits: ['Customer visits', 'Customer visit'], requirements: ['Requirement collection', 'চাহিদা সংগ্রহ'],
  admin_review: ['Admin review pending', 'Admin review বাকি'], customer_approval: ['Customer approval pending', 'গ্রাহকের অনুমোদন বাকি'],
  proposal: ['Proposal follow-ups', 'Proposal follow-up'], quotation: ['Quotation follow-ups', 'Quotation follow-up'], agreement: ['Agreement follow-ups', 'Agreement follow-up'],
  payment: ['Payment follow-ups', 'Payment follow-up'], delivery: ['Delivery follow-ups', 'Delivery follow-up'], support: ['Support & relationship', 'Support ও সম্পর্ক'],
};
export type Priority = 'urgent' | 'high' | 'normal' | 'low';
export const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
export const PRIORITY_LABEL: Record<Priority, L> = { urgent: ['Urgent', 'জরুরি'], high: ['High', 'বেশি'], normal: ['Normal', 'সাধারণ'], low: ['Low', 'কম'] };
export const OWNER_LABEL: Record<Owner, L> = { me: ['You', 'আপনি'], admin: ['Admin', 'Admin'], customer: ['Customer', 'গ্রাহক'], team: ['Project / Pre-Sales team', 'Project / Pre-Sales দল'] };

/** Where the action button goes. "admin" opens the Admin Panel page (tools that live only there). */
export type Target =
  | { kind: 'visit'; id?: number }       // start or continue the guided visit
  | { kind: 'log' }                     // record a call / meeting
  | { kind: 'followup'; id: number }    // complete / reschedule a follow-up
  | { kind: 'tab'; tab: string }        // a tab of the customer workspace
  | { kind: 'admin'; path: string };    // Admin Panel page

export interface NextAction {
  key: string; stage: StageKey; category: TaskCategory; owner: Owner; priority: Priority;
  title: L; why: L; how: L; cta: L; target: Target;
  /** Set when the salesperson cannot move forward; explains exactly why. */
  blocked: L | null;
  due: string | null;
  /** Admin Panel tools needed for this action (the salesperson's role must have them). */
  needsPermission?: string;
}

const fill = (l: L, v: Record<string, string | number>) => l.map((s) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''))) as unknown as L;
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dayOf = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : null);

/**
 * The single most useful thing the salesperson can do for this customer now.
 * `perms` are the signed-in user's permissions; actions that need a permission they lack are given to the team instead.
 */
export function nextAction(s: Snapshot, perms: ReadonlySet<string> | string[]): NextAction {
  const can = (p: string) => (perms instanceof Set ? perms.has(p) : (perms as string[]).includes(p));
  const v = { name: s.customer.name, num: s.quote?.number ?? '', code: s.project?.code ?? '', pct: s.myDraft?.percent ?? 0, stage: s.project?.stage?.replace(/_/g, ' ') ?? '' };
  const A = (x: Omit<NextAction, 'title' | 'why' | 'how' | 'cta' | 'blocked'> & { title: L; why: L; how: L; cta: L; blocked?: L | null }): NextAction =>
    ({ ...x, title: fill(x.title, v), why: fill(x.why, v), how: fill(x.how, v), cta: x.cta, blocked: x.blocked ? fill(x.blocked, v) : null });
  const admin = `/customers/${s.customer.id}`;
  const fu = s.followups[0];
  const overdue = fu && fu.due_date < s.today ? fu : undefined;
  const dueToday = fu && fu.due_date === s.today ? fu : undefined;
  const d = stageDone(s);
  // Follow-ups can happen at any point: they belong to the first stage that is not finished yet.
  const openStage = STAGE_KEYS.find((k) => !d[k] && k !== 'payment') ?? 'support';

  if (s.customer.status === 'lost')
    return A({ key: 'lost', stage: 'contact', category: 'support', owner: 'me', priority: 'low', due: null, target: { kind: 'log' },
      title: ['{name} is marked as lost', '{name} “হাতছাড়া” হিসেবে চিহ্নিত'],
      why: ['Customers sometimes change their mind. A polite check-in after a few weeks can reopen the conversation.', 'গ্রাহক অনেক সময় মত বদলান। কয়েক সপ্তাহ পরে ভদ্রভাবে খোঁজ নিলে আবার কথা শুরু হতে পারে।'],
      how: ['If they show interest again, record the conversation and continue from the visit.', 'আবার আগ্রহ দেখালে কথোপকথন লিখে visit থেকে চালিয়ে যান।'],
      cta: ['Record a conversation', 'কথোপকথন লিখুন'] });

  if (s.myDraft?.review_status === 'correction_requested')
    return A({ key: 'fix_visit', stage: 'visit', category: 'today', owner: 'me', priority: 'urgent', due: s.today, target: { kind: 'visit', id: s.myDraft.id },
      title: ['Fix the visit for {name} — Admin asked for corrections', '{name}-এর visit ঠিক করুন — Admin সংশোধন চেয়েছেন'],
      why: ['The requirements cannot move to the proposal until the corrected visit is resubmitted.', 'সংশোধিত visit আবার জমা না দিলে চাহিদা proposal-এ যেতে পারবে না।'],
      how: ['Open the steps marked “Needs Attention”, correct them, and submit again. The reference stays the same.', '“মনোযোগ দরকার” লেখা ধাপগুলো খুলে ঠিক করুন, আবার জমা দিন। Reference একই থাকবে।'],
      cta: ['Fix the visit', 'Visit ঠিক করুন'] });

  if (overdue)
    return A({ key: 'followup_overdue', stage: openStage, category: 'today', owner: 'me', priority: 'urgent', due: overdue.due_date, target: { kind: 'followup', id: overdue.id },
      title: ['Call {name} — follow-up is overdue', '{name}-কে call করুন — follow-up-এর সময় পেরিয়ে গেছে'],
      why: [`You promised to get back on ${overdue.due_date}. Late follow-ups are the most common reason customers go cold.`, `${overdue.due_date} তারিখে যোগাযোগের কথা ছিল। দেরিতে follow-up করাই গ্রাহক হারানোর সবচেয়ে বড় কারণ।`],
      how: [overdue.note ? `Reason: ${overdue.note}. Call, record what was said, then mark the follow-up done or set a new date.` : 'Call, record what was said, then mark the follow-up done or set a new date.', overdue.note ? `কারণ: ${overdue.note}। Call করুন, কী কথা হল লিখুন, তারপর follow-up শেষ করুন বা নতুন তারিখ দিন।` : 'Call করুন, কী কথা হল লিখুন, তারপর follow-up শেষ করুন বা নতুন তারিখ দিন।'],
      cta: ['Open follow-up', 'Follow-up খুলুন'] });

  if (s.myDraft)
    return A({ key: 'continue_visit', stage: 'visit', category: dueToday ? 'today' : 'visits', owner: 'me', priority: 'high', due: dueToday?.due_date ?? null, target: { kind: 'visit', id: s.myDraft.id },
      title: ['Continue the visit for {name} ({pct}% done)', '{name}-এর visit চালিয়ে যান ({pct}% সম্পূর্ণ)'],
      why: ['Your answers are saved. The customer’s requirements reach the technical team only after the visit is submitted.', 'আপনার উত্তর save আছে। Visit জমা দিলে তবেই গ্রাহকের চাহিদা technical team-এর কাছে পৌঁছায়।'],
      how: ['Complete every step (each turns green), then submit on the last step.', 'প্রতিটি ধাপ সম্পূর্ণ করুন (সবুজ হবে), তারপর শেষ ধাপে জমা দিন।'],
      cta: ['Continue visit', 'Visit চালিয়ে যান'] });

  if (dueToday)
    return A({ key: 'followup_today', stage: openStage, category: 'today', owner: 'me', priority: 'high', due: dueToday.due_date, target: { kind: 'followup', id: dueToday.id },
      title: ['Follow up with {name} today', 'আজ {name}-এর সঙ্গে follow-up করুন'],
      why: ['You scheduled this follow-up. Keeping promised dates builds trust.', 'এই follow-up আপনি ঠিক করেছিলেন। কথা দেওয়া তারিখ রাখলে ভরসা বাড়ে।'],
      how: [dueToday.note ? `Reason: ${dueToday.note}. Call, record the outcome and set the next date.` : 'Call, record the outcome and set the next date.', dueToday.note ? `কারণ: ${dueToday.note}। Call করুন, ফলাফল লিখুন ও পরের তারিখ দিন।` : 'Call করুন, ফলাফল লিখুন ও পরের তারিখ দিন।'],
      cta: ['Open follow-up', 'Follow-up খুলুন'] });

  if (!d.contact)
    return A({ key: 'first_contact', stage: 'contact', category: 'today', owner: 'me', priority: 'high', due: s.today, target: { kind: 'log' },
      title: ['Call {name} for the first time', '{name}-কে প্রথমবার call করুন'],
      why: ['A new lead is most interested in the first 24 hours. The first call decides whether a visit happens.', 'নতুন Lead প্রথম ২৪ ঘণ্টায় সবচেয়ে আগ্রহী থাকেন। প্রথম call-এই ঠিক হয় visit হবে কিনা।'],
      how: ['Introduce eZentix Labs, ask about their business, and book a visit. Then record the call.', 'eZentix Labs-এর পরিচয় দিন, ব্যবসা নিয়ে জিজ্ঞাসা করুন, visit-এর সময় ঠিক করুন। তারপর call লিখে রাখুন।'],
      cta: ['Record the call', 'Call লিখুন'] });

  if (!d.visit)
    return A({ key: 'start_visit', stage: 'visit', category: 'visits', owner: 'me', priority: 'normal', due: null, target: { kind: 'visit' },
      title: ['Visit {name} and understand their business', '{name}-এর কাছে গিয়ে ব্যবসা বুঝুন'],
      why: ['The visit collects the requirements that the proposal and quotation are built from.', 'Visit-এ যে চাহিদা নেওয়া হয়, তা থেকেই proposal ও quotation তৈরি হয়।'],
      how: ['Start the guided visit at the customer’s place. The app shows every question to ask.', 'গ্রাহকের কাছে গিয়ে guided visit শুরু করুন। App প্রতিটি প্রশ্ন দেখাবে।'],
      cta: ['Start customer visit', 'Customer visit শুরু করুন'] });

  if (!s.crd && s.lastVisit?.review_status === 'pending')
    return A({ key: 'await_visit_review', stage: 'requirements', category: 'admin_review', owner: 'admin', priority: 'low', due: null, target: { kind: 'tab', tab: 'visits' },
      title: ['Admin is reviewing the requirements for {name}', 'Admin {name}-এর চাহিদা দেখছেন'],
      why: ['Management checks every submitted visit before the proposal is prepared.', 'Proposal তৈরির আগে management প্রতিটি জমা দেওয়া visit যাচাই করেন।'],
      how: ['Nothing to do now. You will get a notification if Admin approves or asks for corrections.', 'এখন কিছু করার নেই। Admin অনুমোদন দিলে বা সংশোধন চাইলে notification পাবেন।'],
      blocked: ['The proposal cannot be prepared yet because Admin has not reviewed the visit.', 'Admin visit review না করা পর্যন্ত proposal তৈরি করা যাবে না।'],
      cta: ['View the visit', 'Visit দেখুন'] });

  if (!s.crd && s.lastVisit?.review_status === 'rejected')
    return A({ key: 'visit_rejected', stage: 'requirements', category: 'requirements', owner: 'me', priority: 'high', due: null, target: { kind: 'visit' },
      title: ['The visit for {name} was rejected', '{name}-এর visit বাতিল হয়েছে'],
      why: ['Admin found a problem with the collected requirements. Read the reason on the visit.', 'Admin সংগ্রহ করা চাহিদায় সমস্যা পেয়েছেন। Visit-এ কারণটি পড়ুন।'],
      how: ['Read the reason, talk to the customer again and start a new visit with the correct information.', 'কারণ পড়ুন, গ্রাহকের সঙ্গে আবার কথা বলুন এবং সঠিক তথ্য দিয়ে নতুন visit শুরু করুন।'],
      cta: ['Start a new visit', 'নতুন visit শুরু করুন'] });

  if (!s.crd)
    return can('crd.manage')
      ? A({ key: 'prepare_crd', stage: 'proposal', category: 'proposal', owner: 'me', priority: 'normal', due: null, target: { kind: 'admin', path: admin }, needsPermission: 'crd.manage',
        title: ['Prepare the requirement document (CRD) for {name}', '{name}-এর চাহিদার document (CRD) তৈরি করুন'],
        why: ['The CRD turns the visit into a clear scope the customer approves before any price is given.', 'CRD visit-কে স্পষ্ট পরিধিতে বদলায়; দাম দেওয়ার আগে গ্রাহক এটি অনুমোদন করেন।'],
        how: ['Open the customer in the Admin Panel and create the CRD from the visit.', 'Admin Panel-এ গ্রাহক খুলে visit থেকে CRD তৈরি করুন।'],
        cta: ['Open in Admin Panel', 'Admin Panel-এ খুলুন'] })
      : A({ key: 'await_crd', stage: 'proposal', category: 'proposal', owner: 'team', priority: 'low', due: null, target: { kind: 'tab', tab: 'proposals' },
        title: ['Pre-Sales is preparing the proposal for {name}', 'Pre-Sales {name}-এর proposal তৈরি করছেন'],
        why: ['The requirement document (CRD) is prepared by Pre-Sales from your visit.', 'আপনার visit থেকে Pre-Sales চাহিদার document (CRD) তৈরি করেন।'],
        how: ['Keep the customer warm: tell them the proposal is being prepared. You will be notified when it is ready.', 'গ্রাহককে জানিয়ে রাখুন proposal তৈরি হচ্ছে। তৈরি হলে notification পাবেন।'],
        blocked: ['A quotation cannot be prepared yet because the requirement document (CRD) does not exist.', 'চাহিদার document (CRD) না থাকায় এখনো quotation তৈরি করা যাবে না।'],
        cta: ['View proposals', 'Proposal দেখুন'] });

  const crd = s.crd.status;
  if (['draft', 'internal_review', 'feasibility_review'].includes(crd))
    return A({ key: 'await_crd_review', stage: 'proposal', category: 'admin_review', owner: crd === 'draft' ? 'team' : 'admin', priority: 'low', due: null, target: { kind: 'tab', tab: 'proposals' },
      title: [crd === 'draft' ? 'The proposal for {name} is being drafted' : 'The proposal for {name} is in internal review', crd === 'draft' ? '{name}-এর proposal-এর খসড়া হচ্ছে' : '{name}-এর proposal ভেতরে review হচ্ছে'],
      why: ['The technical team checks feasibility before the customer sees anything, so we never promise what we cannot build.', 'গ্রাহক দেখার আগে technical team যাচাই করে, যাতে যা বানানো যাবে না তার প্রতিশ্রুতি না দিই।'],
      how: ['Nothing to do now. Tell the customer when to expect the proposal if they ask.', 'এখন কিছু করার নেই। গ্রাহক জিজ্ঞাসা করলে কবে proposal পাবেন জানান।'],
      blocked: ['A quotation cannot be prepared yet because the requirement document (CRD) is not approved.', 'চাহিদার document (CRD) অনুমোদিত না হওয়ায় এখনো quotation তৈরি করা যাবে না।'],
      cta: ['View proposals', 'Proposal দেখুন'] });
  if (crd === 'customer_review')
    return A({ key: 'crd_customer_review', stage: 'proposal', category: 'customer_approval', owner: 'customer', priority: 'normal', due: null, target: { kind: 'log' },
      title: ['Ask {name} to review and approve the proposal', '{name}-কে proposal দেখে অনুমোদন দিতে বলুন'],
      why: ['The customer’s written approval of the scope is required before the quotation.', 'Quotation-এর আগে পরিধিতে গ্রাহকের লিখিত অনুমোদন লাগে।'],
      how: ['Call the customer, walk through the document, answer questions and record the conversation. Approval is recorded by the team with a signed confirmation.', 'গ্রাহককে call করে document বুঝিয়ে দিন, প্রশ্নের উত্তর দিন, কথোপকথন লিখুন। স্বাক্ষরিত নিশ্চিতকরণসহ অনুমোদন দল লিখে রাখে।'],
      cta: ['Record the conversation', 'কথোপকথন লিখুন'] });
  if (crd === 'rejected' || crd === 'superseded')
    return A({ key: 'crd_revision', stage: 'proposal', category: 'proposal', owner: 'me', priority: 'high', due: null, target: { kind: 'log' },
      title: ['{name} asked for changes to the proposal', '{name} proposal-এ বদল চেয়েছেন'],
      why: ['A revised requirement document is needed before the quotation can start.', 'Quotation শুরুর আগে সংশোধিত চাহিদার document লাগবে।'],
      how: ['Record exactly what the customer wants changed, then use “Ask Admin for help” so Pre-Sales revises it.', 'গ্রাহক ঠিক কী বদলাতে চান লিখুন, তারপর “Admin-এর সাহায্য চান” দিয়ে Pre-Sales-কে সংশোধন করতে বলুন।'],
      cta: ['Record the revision request', 'সংশোধনের অনুরোধ লিখুন'] });

  // CRD approved → quotation
  const q = s.quote;
  if (!q)
    return can('quotation.manage')
      ? A({ key: 'prepare_quotation', stage: 'quotation', category: 'quotation', owner: 'me', priority: 'high', due: null, target: { kind: 'admin', path: admin }, needsPermission: 'quotation.manage',
        title: ['Prepare the quotation for {name}', '{name}-এর quotation তৈরি করুন'],
        why: ['The customer approved the scope. Now they need the price.', 'গ্রাহক পরিধি অনুমোদন করেছেন। এবার দাম জানাতে হবে।'],
        how: ['Create the quotation from the approved CRD in the Admin Panel and submit it for Admin approval.', 'Admin Panel-এ অনুমোদিত CRD থেকে quotation তৈরি করে Admin-এর অনুমোদনের জন্য জমা দিন।'],
        cta: ['Open in Admin Panel', 'Admin Panel-এ খুলুন'] })
      : A({ key: 'await_quotation', stage: 'quotation', category: 'quotation', owner: 'team', priority: 'low', due: null, target: { kind: 'tab', tab: 'proposals' },
        title: ['The quotation for {name} is being prepared', '{name}-এর quotation তৈরি হচ্ছে'],
        why: ['Quotations are prepared by the sales lead and approved by Admin.', 'Quotation sales lead তৈরি করেন ও Admin অনুমোদন দেন।'],
        how: ['Nothing to do now. You will be notified.', 'এখন কিছু করার নেই। Notification পাবেন।'],
        blocked: ['Your role cannot prepare quotations.', 'আপনার role-এ quotation তৈরির অনুমতি নেই।'],
        cta: ['View quotations', 'Quotation দেখুন'] });
  if (q.status === 'draft')
    return A({ key: 'finish_quotation', stage: 'quotation', category: 'quotation', owner: can('quotation.manage') ? 'me' : 'team', priority: 'normal', due: null, target: { kind: 'admin', path: `/quotations/${q.id}` }, needsPermission: 'quotation.manage',
      title: ['Finish quotation {num} and send it for approval', 'Quotation {num} শেষ করে অনুমোদনে পাঠান'],
      why: ['A draft quotation cannot be shared. Admin must approve the price first.', 'খসড়া quotation পাঠানো যায় না। আগে Admin দাম অনুমোদন করবেন।'],
      how: ['Check items and discount, then submit for approval in the Admin Panel.', 'Item ও discount দেখে Admin Panel-এ অনুমোদনের জন্য জমা দিন।'],
      cta: ['Open quotation', 'Quotation খুলুন'] });
  if (q.status === 'pending_approval')
    return A({ key: 'await_quote_approval', stage: 'quotation', category: 'admin_review', owner: 'admin', priority: 'low', due: null, target: { kind: 'tab', tab: 'proposals' },
      title: ['Quotation {num} is waiting for Admin approval', 'Quotation {num} Admin-এর অনুমোদনের অপেক্ষায়'],
      why: ['Prices and discounts are approved by Admin only. Salespeople cannot approve commercial terms.', 'দাম ও discount শুধু Admin অনুমোদন করেন। Salesperson বাণিজ্যিক শর্ত অনুমোদন করতে পারেন না।'],
      how: ['Nothing to do now. Do not quote a price to the customer until it is approved.', 'এখন কিছু করার নেই। অনুমোদনের আগে গ্রাহককে দাম বলবেন না।'],
      blocked: ['The quotation cannot be shared until Admin approves it.', 'Admin অনুমোদন না দেওয়া পর্যন্ত quotation পাঠানো যাবে না।'],
      cta: ['View quotations', 'Quotation দেখুন'] });
  if (q.status === 'approved')
    return A({ key: 'share_quotation', stage: 'quotation', category: 'quotation', owner: can('quotation.manage') ? 'me' : 'team', priority: 'high', due: s.today, target: { kind: 'admin', path: `/quotations/${q.id}` }, needsPermission: 'quotation.manage',
      title: ['Share quotation {num} with {name}', 'Quotation {num} {name}-কে পাঠান'],
      why: ['The price is approved. The sooner the customer sees it, the warmer the deal stays.', 'দাম অনুমোদিত। গ্রাহক যত তাড়াতাড়ি দেখবেন, আগ্রহ তত থাকবে।'],
      how: ['Mark it as sent in the Admin Panel (this also notifies the customer if messaging is set up), then schedule a follow-up in 2–3 days.', 'Admin Panel-এ “sent” করুন (messaging চালু থাকলে গ্রাহক খবর পাবেন), তারপর ২–৩ দিন পরে follow-up দিন।'],
      cta: ['Open quotation', 'Quotation খুলুন'] });
  if (q.status === 'sent' || q.status === 'viewed')
    return A({ key: 'quote_followup', stage: 'quotation', category: 'quotation', owner: 'me', priority: 'normal', due: dayOf(q.sent_at) ? addDays(dayOf(q.sent_at)!, 3) : null, target: { kind: 'log' },
      title: ['Follow up on quotation {num} with {name}', '{name}-এর সঙ্গে quotation {num} নিয়ে follow-up করুন'],
      why: ['Most customers decide within a week of receiving a quotation, often after one friendly call.', 'বেশিরভাগ গ্রাহক quotation পাওয়ার এক সপ্তাহের মধ্যে সিদ্ধান্ত নেন, প্রায়ই একটি call-এর পরে।'],
      how: ['Ask if they have questions, note any change they want, and record the conversation.', 'প্রশ্ন আছে কিনা জিজ্ঞাসা করুন, কোনো বদল চাইলে লিখুন, কথোপকথন record করুন।'],
      cta: ['Record the conversation', 'কথোপকথন লিখুন'] });
  if (q.status === 'negotiation' || q.status === 'rejected' || q.status === 'expired')
    return A({ key: 'quote_revision', stage: 'quotation', category: 'quotation', owner: 'me', priority: 'high', due: null, target: { kind: 'log' },
      title: [q.status === 'negotiation' ? '{name} wants to negotiate quotation {num}' : 'Quotation {num} was not accepted', q.status === 'negotiation' ? '{name} quotation {num} নিয়ে দরকষাকষি করতে চান' : 'Quotation {num} গৃহীত হয়নি'],
      why: ['Only Admin can change prices or approve discounts. Your job is to record exactly what the customer asked for.', 'দাম বদল বা discount শুধু Admin অনুমোদন করেন। গ্রাহক ঠিক কী চেয়েছেন তা লেখাই আপনার কাজ।'],
      how: ['Record the request, then use “Ask Admin for help” to request a revised quotation. Do not promise a new price.', 'অনুরোধ লিখুন, তারপর “Admin-এর সাহায্য চান” দিয়ে সংশোধিত quotation চান। নতুন দামের প্রতিশ্রুতি দেবেন না।'],
      cta: ['Record the request', 'অনুরোধ লিখুন'] });

  // quotation accepted → agreement
  const ag = s.agreement;
  if (!ag)
    return A({ key: 'prepare_agreement', stage: 'agreement', category: 'agreement', owner: can('agreement.manage') ? 'me' : 'team', priority: 'high', due: null, target: { kind: 'admin', path: `/quotations/${q.id}` }, needsPermission: 'agreement.manage',
      title: ['Record the signed agreement for {name}', '{name}-এর স্বাক্ষরিত agreement লিখুন'],
      why: ['Work can start only after a signed agreement is recorded and approved.', 'স্বাক্ষরিত agreement লেখা ও অনুমোদিত হলে তবেই কাজ শুরু হয়।'],
      how: ['Collect the signed agreement, upload it, and record it on the accepted quotation in the Admin Panel.', 'স্বাক্ষরিত agreement নিয়ে upload করুন এবং Admin Panel-এ গৃহীত quotation-এ লিখুন।'],
      cta: ['Open quotation', 'Quotation খুলুন'] });
  if (ag.status === 'pending_approval')
    return A({ key: 'await_agreement', stage: 'agreement', category: 'admin_review', owner: 'admin', priority: 'low', due: null, target: { kind: 'tab', tab: 'agreements' },
      title: ['The agreement for {name} is waiting for Admin approval', '{name}-এর agreement Admin-এর অনুমোদনের অপেক্ষায়'],
      why: ['Admin confirms the agreement before the project team is assigned.', 'Project team নিযুক্ত করার আগে Admin agreement নিশ্চিত করেন।'],
      how: ['Nothing to do now.', 'এখন কিছু করার নেই।'],
      blocked: ['Project handover cannot start until Admin approves the agreement.', 'Admin agreement অনুমোদন না দেওয়া পর্যন্ত project handover শুরু করা যাবে না।'],
      cta: ['View agreements', 'Agreement দেখুন'] });
  if (ag.status === 'rejected')
    return A({ key: 'agreement_fix', stage: 'agreement', category: 'agreement', owner: 'me', priority: 'high', due: null, target: { kind: 'tab', tab: 'agreements' },
      title: ['The agreement for {name} was not approved', '{name}-এর agreement অনুমোদিত হয়নি'],
      why: ['Admin found a problem with the recorded agreement.', 'Admin লেখা agreement-এ সমস্যা পেয়েছেন।'],
      how: ['Read Admin’s reason, collect a corrected agreement and ask Admin for help if unsure.', 'Admin-এর কারণ পড়ুন, সংশোধিত agreement নিন, নিশ্চিত না হলে Admin-এর সাহায্য চান।'],
      cta: ['View agreements', 'Agreement দেখুন'] });

  // agreement accepted → handover and delivery
  if (!s.project)
    return A({ key: 'handover', stage: 'development', category: 'delivery', owner: can('handover.manage') ? 'me' : 'team', priority: 'high', due: null, target: { kind: 'admin', path: admin }, needsPermission: 'handover.manage',
      title: ['Hand {name} over to the project team', '{name}-কে project team-এর হাতে দিন'],
      why: ['A complete handover means the developers build exactly what was sold.', 'সম্পূর্ণ handover হলে developer ঠিক যা বিক্রি হয়েছে তাই বানান।'],
      how: ['Create the project from the agreement in the Admin Panel and complete the handover checklist.', 'Admin Panel-এ agreement থেকে project তৈরি করে handover checklist পূরণ করুন।'],
      cta: ['Open in Admin Panel', 'Admin Panel-এ খুলুন'] });
  if (s.invoices.outstanding)
    return A({ key: 'payment_followup', stage: 'payment', category: 'payment', owner: 'me', priority: 'normal', due: null, target: { kind: 'log' },
      title: ['Remind {name} about the pending payment', '{name}-কে বাকি payment-এর কথা মনে করিয়ে দিন'],
      why: ['An invoice is issued and not fully paid. Finance verifies every payment — you only remind and record.', 'Invoice ইস্যু হয়েছে, পুরো টাকা আসেনি। Finance প্রতিটি payment যাচাই করে — আপনি শুধু মনে করান ও লিখে রাখুন।'],
      how: ['Call politely, confirm the expected payment date and record it. Never collect OTPs, PINs or card numbers.', 'ভদ্রভাবে call করুন, কবে টাকা দেবেন জেনে লিখে রাখুন। OTP, PIN বা card নম্বর কখনো নেবেন না।'],
      cta: ['Record the conversation', 'কথোপকথন লিখুন'] });
  if (s.project.stage !== 'delivered')
    return A({ key: 'project_progress', stage: 'development', category: 'delivery', owner: 'team', priority: 'low', due: null, target: { kind: 'tab', tab: 'project' },
      title: ['Project {code} for {name} is in progress ({stage})', '{name}-এর project {code} চলছে ({stage})'],
      why: ['The project team is building. Customers stay happy when someone checks in.', 'Project team কাজ করছে। কেউ খোঁজ নিলে গ্রাহক খুশি থাকেন।'],
      how: ['Check in with the customer every 1–2 weeks and pass any new request to the team as a change request.', 'প্রতি ১–২ সপ্তাহে গ্রাহকের খোঁজ নিন; নতুন চাহিদা থাকলে change request হিসেবে দলকে জানান।'],
      cta: ['View project progress', 'Project-এর অগ্রগতি দেখুন'] });
  if (s.feedback === 0)
    return A({ key: 'after_sales', stage: 'support', category: 'support', owner: 'me', priority: 'normal', due: null, target: { kind: 'log' },
      title: ['Check in with {name} after delivery', 'Delivery-র পরে {name}-এর খোঁজ নিন'],
      why: ['Happy customers give referrals and new orders. A check-in shows we care after the sale.', 'খুশি গ্রাহক নতুন গ্রাহক ও নতুন কাজ এনে দেন। বিক্রির পরে খোঁজ নিলে বোঝা যায় আমরা পাশে আছি।'],
      how: ['Ask how the system is working, whether staff need more training, and record the conversation.', 'System কেমন চলছে, staff-এর আরও প্রশিক্ষণ লাগবে কিনা জিজ্ঞাসা করে কথোপকথন লিখুন।'],
      cta: ['Record the conversation', 'কথোপকথন লিখুন'] });
  return A({ key: 'relationship', stage: 'support', category: 'support', owner: 'me', priority: 'low', due: null, target: { kind: 'log' },
    title: [s.openTickets ? '{name} has an open support ticket' : 'Keep in touch with {name}', s.openTickets ? '{name}-এর একটি support ticket খোলা আছে' : '{name}-এর সঙ্গে যোগাযোগ রাখুন'],
    why: ['Long-term relationships bring repeat business.', 'দীর্ঘ সম্পর্ক থেকেই আবার কাজ আসে।'],
    how: ['Check in monthly and note any new need. New needs open a new opportunity.', 'মাসে একবার খোঁজ নিন, নতুন চাহিদা থাকলে লিখুন। নতুন চাহিদা থেকে নতুন সুযোগ খোলে।'],
    cta: ['Record the conversation', 'কথোপকথন লিখুন'] });
}

/** Journey states for display, consistent with the next action. */
export function journey(s: Snapshot, action: NextAction): Journey {
  const done = stageDone(s);
  const lost = s.customer.status === 'lost';
  // Payment can arrive before or after development starts, so it never holds back the "current" marker.
  const firstOpen = STAGE_KEYS.find((k) => !done[k] && k !== 'payment') ?? 'support';
  const current = action.stage && !done[action.stage] ? action.stage : firstOpen;
  const ownerState: Record<Owner, StageState> = { me: 'current', admin: 'waiting_admin', customer: 'waiting_customer', team: 'waiting_team' };
  const stages = STAGE_KEYS.map((key): JourneyStage => {
    if (done[key]) return { key, state: 'done', done: true };
    if (lost) return { key, state: 'closed', done: false };
    if (key === current) return { key, state: ownerState[action.owner], done: false };
    if (key === 'payment' && s.invoices.issued > 0) return { key, state: 'waiting_customer', done: false };
    return { key, state: 'pending', done: false };
  });
  const n = stages.filter((x) => x.done).length;
  return { stages, current, percent: Math.round((n / STAGE_KEYS.length) * 100) };
}

/** Sort for task lists and the "next best action": my actions first, then urgency, then due date. */
export function compareActions(a: NextAction, b: NextAction) {
  const mine = (x: NextAction) => (x.owner === 'me' ? 0 : 1);
  return mine(a) - mine(b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || String(a.due ?? '9999').localeCompare(String(b.due ?? '9999'));
}
