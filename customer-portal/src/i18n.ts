/** Customer Portal translations. Labels from shared files are [English, বাংলা] pairs; customer-entered text is never translated. */
import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { L } from '../../shared/core';

const S = {
  app: ['Customer Portal', 'Customer Portal'], company: ['eZentix Labs LLP', 'eZentix Labs LLP'],
  'nav.home': ['Home', 'হোম'], 'nav.project': ['Project', 'Project'], 'nav.requirements': ['Requirements', 'চাহিদা'], 'nav.documents': ['Documents', 'Document'],
  'nav.proposals': ['Proposals', 'Proposal'], 'nav.billing': ['Billing', 'Billing'], 'nav.support': ['Support', 'Support'], 'nav.profile': ['Profile', 'Profile'], 'nav.more': ['More', 'আরও'],
  'auth.title': ['Welcome back', 'আবার স্বাগতম'], 'auth.sub': ['Sign in to follow your project with eZentix.', 'eZentix-এর সঙ্গে আপনার project দেখতে sign in করুন।'],
  'auth.email': ['Email', 'Email'], 'auth.password': ['Password', 'Password'], 'auth.signin': ['Sign in', 'Sign in'], 'auth.signout': ['Sign out', 'Sign out'],
  'auth.help': ['No account yet? eZentix sends you an invitation link. Forgot your password? Ask your eZentix contact for a new invitation.', 'Account নেই? eZentix আপনাকে আমন্ত্রণের link পাঠাবে। Password ভুলে গেছেন? eZentix-এর কাছে নতুন আমন্ত্রণ চান।'],
  'act.title': ['Activate your account', 'Account চালু করুন'], 'act.sub': ['Choose a password to finish setting up your portal.', 'Portal চালু করতে একটি password দিন।'], 'act.name': ['Your name', 'আপনার নাম'],
  'act.pw': ['New password (10+ characters, letters and numbers)', 'নতুন password (১০+ অক্ষর, letter ও সংখ্যা)'], 'act.go': ['Activate and continue', 'চালু করে এগোন'],
  'home.hello': ['Hello', 'নমস্কার'], 'home.progress': ['Overall progress', 'মোট অগ্রগতি'], 'home.now': ['Happening now', 'এখন চলছে'], 'home.next': ['What happens next', 'এরপর কী'],
  'home.you': ['Waiting for you', 'আপনার জন্য অপেক্ষা'], 'home.team': ['eZentix is working on it', 'eZentix কাজ করছে'], 'home.allclear': ['Nothing is waiting for you right now.', 'এখন আপনার কিছু করার নেই।'],
  'home.payment': ['Payments', 'Payment'], 'home.tickets': ['Open tickets', 'খোলা ticket'], 'home.docs': ['Documents', 'Document'], 'home.milestones': ['Milestones', 'Milestone'],
  'home.news': ['Latest updates', 'সর্বশেষ খবর'], 'home.links': ['Your project links', 'আপনার project link'],
  'pay.none': ['No invoices yet', 'এখনো invoice নেই'], 'pay.paid': ['All paid', 'সব পরিশোধিত'], 'pay.due': ['Payment due', 'টাকা বাকি'], 'pay.overdue': ['Overdue', 'সময় পেরিয়েছে'],
  'proj.title': ['Your project journey', 'আপনার project-এর যাত্রা'], 'proj.none': ['Your project will appear here once work is scheduled.', 'কাজ শুরু হলে আপনার project এখানে দেখা যাবে।'], 'proj.tasks': ['Build progress', 'কাজের অগ্রগতি'], 'proj.target': ['Target date', 'লক্ষ্য তারিখ'],
  'req.title': ['Your requirements', 'আপনার চাহিদা'], 'req.sub': ['Fill this in at your own pace. Everything saves automatically and you can continue on another device.', 'নিজের সময়মতো পূরণ করুন। সব নিজে থেকে save হয়, অন্য device-এ চালিয়ে যেতে পারবেন।'],
  'req.saving': ['Saving…', 'Save হচ্ছে…'], 'req.saved': ['All changes saved', 'সব save হয়েছে'], 'req.unsaved': ['Unsaved changes', 'Save হয়নি'], 'req.failed': ['Not saved — check your connection', 'Save হয়নি — সংযোগ দেখুন'],
  'req.stale': ['Changed on another device.', 'অন্য device-এ বদলানো হয়েছে।'], 'req.reload': ['Load latest', 'সর্বশেষটি আনুন'], 'req.retry': ['Retry', 'আবার চেষ্টা'],
  'req.review': ['Review and submit', 'দেখে জমা দিন'], 'req.submit': ['Submit requirements', 'চাহিদা জমা দিন'], 'req.missing': ['Please complete these first:', 'আগে এগুলো পূরণ করুন:'],
  'req.submitted': ['Submitted — our team is reviewing it.', 'জমা হয়েছে — আমাদের দল দেখছে।'], 'req.approved': ['Approved by eZentix. Thank you!', 'eZentix অনুমোদন করেছে। ধন্যবাদ!'],
  'req.changes': ['Our team asked for more information:', 'আমাদের দল আরও তথ্য চেয়েছে:'], 'req.versions': ['Submitted versions', 'জমা দেওয়া version'], 'req.prev': ['Previous', 'আগের'], 'req.next': ['Next', 'পরের'],
  'req.uploads': ['Files for this section', 'এই অংশের file'], 'req.complete': ['Complete', 'সম্পূর্ণ'], 'req.pending': ['Needs answers', 'উত্তর বাকি'], 'req.empty': ['Not started', 'শুরু হয়নি'],
  'doc.title': ['Documents', 'Document'], 'doc.upload': ['Upload a document', 'Document upload করুন'], 'doc.drop': ['Tap to choose a file (PDF, image, Word, Excel — up to 10 MB)', 'File বেছে নিতে চাপুন (PDF, ছবি, Word, Excel — ১০ MB পর্যন্ত)'],
  'doc.category': ['Category', 'ধরন'], 'doc.all': ['All', 'সব'], 'doc.none': ['No documents here yet.', 'এখনো কোনো document নেই।'], 'doc.download': ['Download', 'Download'], 'doc.version': ['Version', 'Version'], 'doc.by': ['By', 'দিয়েছেন'],
  'prop.title': ['Proposals and quotations', 'Proposal ও quotation'], 'prop.specs': ['Requirement specifications', 'চাহিদার specification'], 'prop.quotes': ['Quotations', 'Quotation'],
  'prop.approve': ['Approve', 'সম্মতি দিন'], 'prop.revise': ['Request changes', 'বদল চান'], 'prop.reject': ['Decline', 'প্রত্যাখ্যান'], 'prop.note': ['Your comments', 'আপনার মন্তব্য'], 'prop.send': ['Send response', 'উত্তর পাঠান'],
  'prop.legal': ['Your response is recorded with your name and the time. The formal agreement is signed separately.', 'আপনার উত্তর নাম ও সময় সহ লেখা থাকে। আনুষ্ঠানিক agreement আলাদাভাবে স্বাক্ষর হয়।'],
  'prop.valid': ['Valid until', 'মেয়াদ'], 'prop.total': ['Total', 'মোট'], 'prop.pdf': ['View PDF', 'PDF দেখুন'], 'prop.responded': ['You responded', 'আপনি উত্তর দিয়েছেন'], 'prop.none': ['Nothing to review yet.', 'এখনো দেখার কিছু নেই।'],
  'shop.open': ['Buy a product or service', 'Product বা service কিনুন'],
  'bill.title': ['Billing', 'Billing'], 'bill.invoices': ['Invoices', 'Invoice'], 'bill.receipts': ['Verified payments', 'যাচাই করা payment'], 'bill.outstanding': ['Outstanding', 'বাকি'], 'bill.paid': ['Paid', 'পরিশোধ'], 'bill.due': ['Due', 'শেষ তারিখ'], 'bill.none': ['No invoices yet.', 'এখনো invoice নেই।'],
  'sup.title': ['Support', 'Support'], 'sup.new': ['New ticket', 'নতুন ticket'], 'sup.subject': ['Subject', 'বিষয়'], 'sup.describe': ['Describe the problem', 'সমস্যা লিখুন'], 'sup.category': ['Category', 'ধরন'], 'sup.priority': ['Priority', 'গুরুত্ব'],
  'sup.create': ['Send to support', 'Support-এ পাঠান'], 'sup.mine': ['Your tickets', 'আপনার ticket'], 'sup.none': ['No tickets yet.', 'এখনো ticket নেই।'], 'sup.reply': ['Write a reply', 'উত্তর লিখুন'], 'sup.send': ['Send', 'পাঠান'],
  'sup.reopen': ['Reopen ticket', 'Ticket আবার খুলুন'], 'sup.reason': ['Why reopen?', 'কেন আবার খুলছেন?'], 'sup.attach': ['Attach a screenshot', 'Screenshot যোগ করুন'], 'sup.kb': ['Help articles', 'সাহায্য'], 'sup.feedback': ['Rate our service', 'আমাদের সেবার rating দিন'],
  'sup.thanks': ['Thank you for your feedback!', 'মতামতের জন্য ধন্যবাদ!'], 'sup.resolution': ['Resolution', 'সমাধান'], 'sup.team': ['eZentix', 'eZentix'], 'sup.you': ['You', 'আপনি'],
  'pro.title': ['Profile and settings', 'Profile ও setting'], 'pro.business': ['Business contact details', 'ব্যবসার যোগাযোগ'], 'pro.users': ['People with access', 'যাঁদের access আছে'], 'pro.invite': ['Invite a colleague', 'সহকর্মীকে আমন্ত্রণ'],
  'pro.inviteSent': ['Invitation created. It was also sent by email if email is set up. Share this link only with that person:', 'আমন্ত্রণ তৈরি। Email চালু থাকলে email-এও গেছে। Link শুধু ওই ব্যক্তিকে দিন:'],
  'pro.notify': ['Notifications', 'Notification'], 'pro.email': ['Email me about my project', 'Project নিয়ে email পাঠাবেন'], 'pro.wa': ['WhatsApp me important updates (I agree to receive WhatsApp messages from eZentix)', 'জরুরি খবর WhatsApp-এ পাঠাবেন (eZentix-এর WhatsApp message পেতে আমি রাজি)'],
  'pro.security': ['Security', 'নিরাপত্তা'], 'pro.current': ['Current password', 'এখনকার password'], 'pro.new': ['New password', 'নতুন password'], 'pro.change': ['Change password', 'Password বদলান'], 'pro.everywhere': ['Sign out on all devices', 'সব device থেকে sign out'],
  'pro.language': ['Language', 'ভাষা'], 'pro.saved': ['Saved.', 'Save হয়েছে।'], 'pro.owner': ['Owner', 'মালিক'], 'pro.member': ['Member', 'সদস্য'], 'pro.deactivate': ['Remove access', 'Access বন্ধ'], 'pro.activate': ['Restore access', 'Access চালু'],
  'common.save': ['Save', 'Save করুন'], 'common.cancel': ['Cancel', 'বাতিল'], 'common.loading': ['Loading…', 'আসছে…'], 'common.retry': ['Try again', 'আবার চেষ্টা'], 'common.choose': ['Choose…', 'বেছে নিন…'],
  'common.required': ['This is needed.', 'এটি দিতে হবে।'], 'common.invalid': ['Not valid.', 'সঠিক নয়।'], 'common.tooLong': ['Too long.', 'অনেক বড়।'], 'common.yes': ['Yes', 'হ্যাঁ'], 'common.no': ['No', 'না'], 'common.notSure': ['Not sure', 'নিশ্চিত নই'],
  'common.back': ['Back', 'ফিরুন'], 'common.open': ['Open', 'খুলুন'], 'common.view': ['View', 'দেখুন'], 'common.notFound': ['Not found.', 'পাওয়া যায়নি।'], 'common.notifications': ['Notifications', 'Notification'], 'common.markRead': ['Mark all read', 'সব পড়া হয়েছে'],
} satisfies Record<string, L>;
export type Key = keyof typeof S;
export type Lang = 'en' | 'bn';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const Ctx = createContext<{ lang: Lang; setLang(l: Lang): void }>(null!);
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(read('ezx-customer-lang') === 'bn' ? 'bn' : 'en');
  useEffect(() => { document.documentElement.lang = lang; write('ezx-customer-lang', lang); }, [lang]);
  return createElement(Ctx.Provider, { value: { lang, setLang } }, children);
}
export const usePrefs = () => useContext(Ctx);
export function useT() {
  const { lang } = usePrefs();
  const i = lang === 'bn' ? 1 : 0;
  const t = useCallback((k: Key) => S[k][i], [i]);
  const tl = useCallback((l: L | readonly string[] | undefined | null) => (l ? l[i] || l[0] : ''), [i]);
  return { t, tl, lang, i };
}
