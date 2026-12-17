/**
 * Portal translations. Screen text lives here by key; form labels, statuses and guidance come from
 * shared/core.ts and shared/salesportal.ts as [English, বাংলা] pairs. Customer-entered text is never translated.
 */
import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { L } from '../../shared/core';

const S = {
  app: ['Zen OS Sales', 'Zen OS Sales'],
  company: ['eZentix Labs LLP', 'eZentix Labs LLP'],
  // navigation
  'nav.home': ['Home', 'হোম'], 'nav.customers': ['Customers', 'গ্রাহক'], 'nav.new': ['New visit', 'নতুন visit'], 'nav.tasks': ['Tasks', 'কাজ'], 'nav.profile': ['Profile', 'Profile'],
  'nav.dashboard': ['My Dashboard', 'আমার Dashboard'], 'nav.myCustomers': ['My Customers', 'আমার গ্রাহক'], 'nav.myLeads': ['My Leads', 'আমার Lead'], 'nav.all': ['All', 'সব'],
  'nav.todayVisits': ['Today’s Visits', 'আজকের Visit'], 'nav.upcoming': ['Upcoming Follow-ups', 'আসন্ন Follow-up'], 'nav.overdue': ['Overdue Follow-ups', 'দেরি হয়ে যাওয়া Follow-up'],
  'nav.completed': ['My Completed Tasks', 'আমার শেষ করা কাজ'], 'nav.pending': ['Pending Tasks', 'বাকি কাজ'], 'nav.language': ['Language Settings', 'ভাষা'],
  'nav.notifications': ['Notifications', 'Notification'], 'nav.drafts': ['Visits in progress', 'চলমান visit'],
  // auth
  'auth.title': ['Salesman Portal', 'Salesman Portal'], 'auth.sub': ['Sign in with your Zen OS employee account.', 'আপনার Zen OS কর্মী account দিয়ে sign in করুন।'],
  'auth.email': ['Email', 'Email'], 'auth.password': ['Password', 'Password'], 'auth.signin': ['Sign in', 'Sign in'], 'auth.signout': ['Sign out', 'Sign out'],
  'auth.forgot': ['Forgot your password? Ask your administrator for a reset code.', 'Password ভুলে গেছেন? Administrator-এর কাছে reset code চান।'],
  'auth.notSales': ['This portal is for employees who record customer visits. Your role does not include that. Please use the Admin Panel.', 'এই portal customer visit লেখার কর্মীদের জন্য। আপনার role-এ সেই অনুমতি নেই। Admin Panel ব্যবহার করুন।'],
  'auth.openAdmin': ['Open Admin Panel', 'Admin Panel খুলুন'], 'auth.setPassword': ['Set your own password', 'নিজের password দিন'],
  'auth.tempPassword': ['Temporary password', 'অস্থায়ী password'], 'auth.newPassword': ['New password (10+ characters, letters and numbers)', 'নতুন password (১০+ অক্ষর, letter ও সংখ্যা)'],
  'auth.changePassword': ['Change password', 'Password বদলান'], 'auth.passwordChanged': ['Password changed.', 'Password বদলানো হয়েছে।'],
  // dashboard counts
  'c.assigned': ['Assigned customers', 'দায়িত্বের গ্রাহক'], 'c.new_leads': ['New leads', 'নতুন Lead'], 'c.active_customers': ['Active customers', 'সক্রিয় গ্রাহক'],
  'c.visits_completed': ['Visits completed', 'সম্পূর্ণ visit'], 'c.pending_visits': ['Pending visits', 'বাকি visit'], 'c.followups_due': ['Follow-ups due', 'Follow-up বাকি'],
  'c.completed_forms': ['Completed requirement forms', 'সম্পূর্ণ চাহিদা form'], 'c.pending_submissions': ['Pending submissions', 'জমা বাকি'],
  'home.hello': ['Hello', 'নমস্কার'], 'home.corrections': ['Management asked you to correct these visits', 'Management এই visit-গুলো ঠিক করতে বলেছেন'],
  'home.nothingToday': ['Nothing planned for today.', 'আজকের জন্য কিছু ঠিক করা নেই।'], 'home.startVisit': ['Start a customer visit', 'Customer visit শুরু করুন'],
  // customers
  'cust.search': ['Search name, phone or city', 'নাম, phone বা শহর দিয়ে খুঁজুন'], 'cust.none': ['No customers here yet.', 'এখানে এখনো কোনো গ্রাহক নেই।'],
  'cust.add': ['Add new customer / lead', 'নতুন গ্রাহক / Lead যোগ করুন'], 'cust.call': ['Call', 'Call'], 'cust.startVisit': ['Start visit', 'Visit শুরু'], 'cust.continueVisit': ['Continue visit', 'Visit চালিয়ে যান'],
  'cust.lastVisit': ['Last visit', 'শেষ visit'], 'cust.followup': ['Follow-up', 'Follow-up'], 'cust.visits': ['Visits', 'Visit'], 'cust.followups': ['Follow-ups', 'Follow-up'],
  'cust.history': ['Activity history', 'কাজের ইতিহাস'], 'cust.requirements': ['Requirements', 'চাহিদা'], 'cust.details': ['Details', 'বিস্তারিত'],
  'cust.addFollowup': ['Add follow-up', 'Follow-up যোগ করুন'], 'cust.done': ['Mark done', 'হয়েছে'], 'cust.outcome': ['What happened?', 'কী হল?'], 'cust.dueDate': ['Date', 'তারিখ'], 'cust.note': ['Note', 'নোট'],
  'cust.dupTitle': ['This customer may already exist', 'এই গ্রাহক হয়তো আগেই আছেন'], 'cust.dupAdd': ['It is a different business — add anyway', 'এটি আলাদা ব্যবসা — তবুও যোগ করুন'],
  'cust.created': ['Customer saved.', 'গ্রাহক save হয়েছে।'], 'cust.pick': ['Choose the customer you are visiting', 'যে গ্রাহকের কাছে যাচ্ছেন তাঁকে বেছে নিন'],
  'cust.newInstead': ['Not in the list? Add a new customer', 'তালিকায় নেই? নতুন গ্রাহক যোগ করুন'], 'cust.readonly': ['This customer is now assigned to someone else.', 'এই গ্রাহক এখন অন্য কারো দায়িত্বে।'],
  // visit wizard
  'v.progress': ['Customer Visit Progress', 'Customer Visit-এর অগ্রগতি'], 'v.overall': ['Overall Progress', 'মোট অগ্রগতি'], 'v.step': ['Step', 'ধাপ'], 'v.of': ['of', '/'],
  'v.allSteps': ['All steps', 'সব ধাপ'], 'v.guide': ['How to do this step', 'এই ধাপ কীভাবে করবেন'],
  'g.what': ['What to do', 'কী করবেন'], 'g.why': ['Why it matters', 'কেন দরকার'], 'g.ask': ['What to ask', 'কী জিজ্ঞাসা করবেন'], 'g.enter': ['What to enter', 'কী লিখবেন'], 'g.check': ['Check before continuing', 'এগোনোর আগে দেখে নিন'],
  'v.prev': ['Previous', 'আগের'], 'v.next': ['Next', 'পরের'], 'v.save': ['Save Draft', 'খসড়া Save'], 'v.complete': ['Complete Step', 'ধাপ সম্পূর্ণ'],
  'v.saving': ['Saving…', 'Save হচ্ছে…'], 'v.saved': ['Saved', 'Save হয়েছে'], 'v.unsaved': ['Not saved yet', 'এখনো save হয়নি'], 'v.saveFailed': ['Not saved. Check the connection and try again.', 'Save হয়নি। সংযোগ দেখে আবার চেষ্টা করুন।'],
  'v.retry': ['Retry', 'আবার চেষ্টা'], 'v.reload': ['Load latest', 'সর্বশেষটি আনুন'], 'v.stale': ['This visit was changed on another device. Load the latest version before continuing.', 'এই visit অন্য device-এ বদলেছে। এগোনোর আগে সর্বশেষ version আনুন।'],
  'v.fix': ['Please fix these before completing this step:', 'এই ধাপ সম্পূর্ণ করার আগে এগুলো ঠিক করুন:'], 'v.stepDone': ['Step completed and saved.', 'ধাপ সম্পূর্ণ ও save হয়েছে।'],
  'v.readOnly': ['This visit is read-only.', 'এই visit শুধু দেখা যাবে।'], 'v.correction': ['Correction requested by management', 'Management সংশোধন চেয়েছেন'],
  'v.checklist': ['Checklist', 'যা যা করেছেন'], 'v.location': ['Use my current location', 'আমার এখনকার location দিন'], 'v.locating': ['Finding location…', 'Location খোঁজা হচ্ছে…'],
  'v.locationFail': ['Location not available. Paste a Google Maps link instead.', 'Location পাওয়া যায়নি। Google Maps link লিখে দিন।'],
  'v.photos': ['Photos', 'ছবি'], 'v.addPhoto': ['Take or add photo', 'ছবি তুলুন বা যোগ করুন'], 'v.uploading': ['Uploading…', 'Upload হচ্ছে…'],
  'v.photoHint': ['Photos are uploaded right away and kept with this visit.', 'ছবি সঙ্গে সঙ্গে upload হয়ে এই visit-এ থাকে।'],
  'v.moduleMore': ['More details', 'আরও বিস্তারিত'], 'v.modulesChosen': ['modules decided', 'টি module ঠিক হয়েছে'],
  'v.printer': ['Printer', 'Printer'], 'v.addPrinter': ['Add printer', 'Printer যোগ করুন'], 'v.remove': ['Remove', 'সরান'],
  'v.pendingValidation': ['Compatibility: Pending Technical Validation. Do not promise that this printer will work.', 'Compatibility: Technical যাচাই বাকি। এই printer চলবে এমন প্রতিশ্রুতি দেবেন না।'],
  'v.requirement': ['Requirement', 'চাহিদা'], 'v.addRequirement': ['Add requirement', 'চাহিদা যোগ করুন'], 'v.expected': ['Expected result', 'প্রত্যাশিত ফলাফল'],
  'v.summary': ['Summary to review with the customer', 'গ্রাহকের সঙ্গে মিলিয়ে দেখার সারাংশ'],
  'v.notBinding': ['This is your record that the summary was reviewed. It is not a customer signature or a binding approval.', 'এটি শুধু আপনার লেখা যে সারাংশ মিলিয়ে দেখা হয়েছে। এটি গ্রাহকের স্বাক্ষর বা বাধ্যতামূলক অনুমোদন নয়।'],
  'v.submit': ['Submit visit', 'Visit জমা দিন'], 'v.submitting': ['Submitting…', 'জমা হচ্ছে…'], 'v.incomplete': ['These steps are not complete:', 'এই ধাপগুলো সম্পূর্ণ হয়নি:'],
  'v.ready': ['All steps are complete. You can submit.', 'সব ধাপ সম্পূর্ণ। এবার জমা দিতে পারেন।'], 'v.submitted': ['Visit submitted', 'Visit জমা হয়েছে'],
  'v.reference': ['Visit reference', 'Visit reference'], 'v.followupCreated': ['Follow-up created for', 'Follow-up তৈরি হয়েছে'], 'v.backHome': ['Back to home', 'হোমে ফিরুন'],
  'v.go': ['Go to step', 'ধাপে যান'], 'v.leave': ['You have unsaved changes on this step.', 'এই ধাপে save না হওয়া বদল আছে।'], 'v.none': ['None', 'কিছু নেই'],
  'v.review': ['Review', 'Review'], 'v.by': ['by', ''],
  // tasks / profile / misc
  'tasks.none': ['No pending tasks. Well done!', 'কোনো বাকি কাজ নেই। খুব ভালো!'], 'tasks.markRead': ['Mark all read', 'সব পড়া হয়েছে'],
  'profile.role': ['Role', 'Role'], 'profile.install': ['Tip: in Chrome, use “Add to Home screen” to open this portal like an app.', 'Tip: Chrome-এ “Add to Home screen” দিলে এই portal app-এর মতো খুলবে।'],
  'common.loading': ['Loading…', 'আসছে…'], 'common.retry': ['Try again', 'আবার চেষ্টা করুন'], 'common.save': ['Save', 'Save করুন'], 'common.cancel': ['Cancel', 'বাতিল'],
  'common.required': ['This is needed.', 'এটি দিতে হবে।'], 'common.invalid': ['Not valid.', 'সঠিক নয়।'], 'common.tooLong': ['Too long.', 'অনেক বড়।'], 'common.choose': ['Choose…', 'বেছে নিন…'],
  'common.yes': ['Yes', 'হ্যাঁ'], 'common.no': ['No', 'না'], 'common.notSure': ['Not sure', 'নিশ্চিত নই'], 'common.today': ['Today', 'আজ'], 'common.back': ['Back', 'ফিরুন'],
  'common.updated': ['Updated', 'আপডেট'], 'common.notFound': ['Not found, or not assigned to you.', 'পাওয়া যায়নি, অথবা আপনার দায়িত্বে নেই।'],
} satisfies Record<string, L>;
export type Key = keyof typeof S;

export type Lang = 'en' | 'bn';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

interface Prefs { lang: Lang; setLang(l: Lang): void }
const Ctx = createContext<Prefs>(null!);
/** Language is remembered per browser right away, and per employee on the server once signed in. */
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(read('ezx-sales-lang') === 'bn' ? 'bn' : 'en');
  useEffect(() => { document.documentElement.lang = lang; write('ezx-sales-lang', lang); }, [lang]);
  return createElement(Ctx.Provider, { value: { lang, setLang } }, children);
}
export const usePrefs = () => useContext(Ctx);

/** t('nav.home') for screen text, tl(['English','বাংলা']) for shared labels. */
export function useT() {
  const { lang } = usePrefs();
  const i = lang === 'bn' ? 1 : 0;
  const t = useCallback((k: Key) => S[k][i], [i]);
  const tl = useCallback((l: L | undefined | null) => (l ? l[i] || l[0] : ''), [i]);
  return { t, tl, lang };
}
