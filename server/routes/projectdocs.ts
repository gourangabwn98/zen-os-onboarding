/**
 * Generated project documents: customer user manual, requirement summary, UAT checklist, handover checklist, completion report.
 * Built from the project's real records (approved scope, delivery details, tests). Sections for features that are not in the
 * approved scope are left out, so the manual never claims a feature the customer did not get. No passwords or secrets are included.
 * Each PDF is stored in file storage as a versioned attachment linked to the customer and project.
 */
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { count, find, insert, one } from '../db';
import { activity, audit, bad, h, idOf, need, pick } from '../lib';
import { esc, htmlTable, renderPdf } from '../export';
import { storage } from '../storage';
import { emit } from '../comms';
import { MODULES, labelOf } from '../../shared/core';
import { REQ_SECTIONS } from '../../shared/customerreq';
import { deliveryChecklist, handoverChecklist, scopeRequirements } from '../rules';
import { projectFor } from './projects';

export const projectDocs = Router();
export const DOC_KINDS: [string, [string, string], string, 'customer' | 'internal'][] = [
  ['manual', ['User manual', 'User manual'], 'manual', 'customer'],
  ['requirements', ['Requirement summary', 'চাহিদার সারাংশ'], 'requirement', 'customer'],
  ['uat', ['UAT checklist', 'UAT checklist'], 'uat', 'customer'],
  ['handover', ['Project handover checklist', 'Project handover checklist'], 'delivery', 'internal'],
  ['completion', ['Project completion report', 'Project সমাপ্তির report'], 'delivery', 'customer'],
];

const step = (items: string[]) => `<ol>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
const sec = (n: number, title: string, html: string) => `<h2>${n}. ${esc(title)}</h2>${html}`;
const p = (t: string) => `<p>${esc(t)}</p>`;

async function manualHtml(pr: any, c: any, lang: 0 | 1) {
  const t = (en: string, bn: string) => (lang ? bn : en);
  const scope = await scopeRequirements(pr);
  const mods = new Set(scope.map((r) => r.module_key).filter(Boolean));
  const has = (...k: string[]) => k.some((x) => mods.has(x));
  const d = pr.delivery ?? {};
  const links: { label: string; url: string }[] = pr.links ?? [];
  const parts: [string, string][] = [];
  parts.push([t('About eZentix Labs LLP', 'eZentix Labs LLP পরিচিতি'), p(t('eZentix Labs LLP designs and builds websites, applications and the Zen OS restaurant platform, and supports them after delivery.', 'eZentix Labs LLP website, application ও Zen OS restaurant platform তৈরি করে এবং delivery-র পরেও support দেয়।'))]);
  parts.push([t('Your project', 'আপনার project'), htmlTable([t('Item', 'বিষয়'), t('Details', 'বিবরণ')], [[t('Business', 'ব্যবসা'), c.business_name || c.restaurant_name], [t('Project', 'Project'), `${pr.name} (${pr.code})`], [t('Version delivered', 'Delivery version'), d.version ?? '—'], [t('Delivery date', 'Delivery-র তারিখ'), d.delivery_date ?? '—']])]);
  parts.push([t('What your system includes', 'আপনার system-এ কী আছে'), scope.length ? htmlTable([t('Feature', 'Feature'), t('What it does for you', 'আপনার কী কাজে লাগে')], scope.map((r) => [r.module_key ? labelOf(MODULES, r.module_key)[lang] : r.title, r.behavior || r.description || r.acceptance || '—'])) : p(t('The approved scope is listed in your requirement specification.', 'অনুমোদিত পরিধি আপনার চাহিদার specification-এ আছে।'))]);
  parts.push([t('Website and access links', 'Website ও access link'), links.length ? htmlTable([t('Link', 'Link'), 'URL'], links.map((l) => [l.label, l.url])) : p(t('Your links are listed in the Customer Portal under Project.', 'আপনার link Customer Portal-এর Project পাতায় আছে।'))]);
  parts.push([t('How to sign in', 'কীভাবে sign in করবেন'), step([t('Open the admin link above in Chrome.', 'উপরের admin link Chrome-এ খুলুন।'), t('Enter the email address given to you at handover.', 'Handover-এ দেওয়া email লিখুন।'), t('Enter your password. It was set by you; eZentix never sends passwords in documents, email or WhatsApp.', 'Password লিখুন। এটি আপনি নিজে দিয়েছেন; eZentix কখনো document, email বা WhatsApp-এ password পাঠায় না।'), t('Choose Sign in.', 'Sign in চাপুন।')])]);
  parts.push([t('Using the dashboard', 'Dashboard ব্যবহার'), step([t('The menu on the left (or ☰ on a phone) opens each part of the system.', 'বাঁদিকের menu (phone-এ ☰) থেকে প্রতিটি অংশ খোলে।'), t('The dashboard shows today’s key numbers.', 'Dashboard-এ আজকের প্রধান সংখ্যা দেখায়।'), t('Use the language switch at the top if available.', 'উপরের ভাষা বদলের বোতাম ব্যবহার করুন (থাকলে)।')])]);
  if (has('pos', 'qr_ordering', 'online', 'takeaway', 'delivery', 'table', 'waiter', 'kds')) parts.push([t('Managing orders', 'Order সামলানো'), step([
    ...(has('qr_ordering', 'online', 'takeaway') ? [t('New orders appear in the Orders screen as soon as they are placed.', 'Order দেওয়া মাত্র Orders পাতায় দেখা যায়।')] : []),
    ...(has('kds') ? [t('The kitchen sees each order on the Kitchen Display; mark it ready when done.', 'Kitchen Display-এ kitchen প্রতিটি order দেখে; হয়ে গেলে ready করুন।')] : []),
    ...(has('pos') ? [t('Create the bill from the order and record the payment method.', 'Order থেকে bill তৈরি করে payment-এর মাধ্যম লিখুন।')] : []),
    ...(has('delivery') ? [t('Assign home deliveries and update their status until delivered.', 'Home delivery দিয়ে delivered না হওয়া পর্যন্ত status বদলান।')] : []),
  ])]);
  if (has('inventory', 'purchase', 'supplier', 'recipe', 'ingredient')) parts.push([t('Products, stock and purchases', 'Product, stock ও কেনাকাটা'), step([t('Open Inventory to see current stock.', 'বর্তমান stock দেখতে Inventory খুলুন।'), t('Record purchases from suppliers when goods arrive.', 'মাল এলে supplier-এর কেনাকাটা লিখুন।'), t('Check low-stock items every day.', 'প্রতিদিন কম stock-এর জিনিস দেখুন।')])]);
  if (has('staff', 'roles')) parts.push([t('Users and permissions', 'User ও অনুমতি'), step([t('Only the owner account should add or remove staff.', 'শুধু মালিকের account staff যোগ বা বাদ দেবে।'), t('Give each person their own login; never share one account.', 'প্রত্যেককে আলাদা login দিন; একটি account ভাগ করবেন না।'), t('Remove access the same day someone leaves.', 'কেউ চলে গেলে সেদিনই access বন্ধ করুন।')])]);
  if (has('reports', 'gst', 'cash', 'expense')) parts.push([t('Reports', 'Report'), step([t('Open Reports and choose the date range.', 'Reports খুলে তারিখের সীমা বেছে নিন।'), t('Download or print a report for your accountant if needed.', 'দরকারে accountant-এর জন্য report download বা print করুন।')])]);
  parts.push([t('Uploading images and documents', 'ছবি ও document upload'), p(t('Use JPG, PNG or WEBP images under 10 MB. To send content to eZentix, use Documents → Upload in the Customer Portal.', '১০ MB-এর কম JPG, PNG বা WEBP ছবি ব্যবহার করুন। eZentix-কে content পাঠাতে Customer Portal-এর Documents → Upload ব্যবহার করুন।'))]);
  parts.push([t('Using it on a phone', 'Phone-এ ব্যবহার'), p(t('Open the same link in Chrome on Android. Use “Add to Home screen” for one-tap access. Keep the phone updated and charged during business hours.', 'Android-এর Chrome-এ একই link খুলুন। এক চাপে খুলতে “Add to Home screen” করুন। Phone আপডেট রাখুন ও কাজের সময় charge রাখুন।'))]);
  if (c.android_requested) parts.push([t('Printing from the Admin Android phone', 'Admin Android phone থেকে printing'), p(t('Printing works only from the designated Admin Android phone, which must stay at the restaurant, switched on and connected. Waiter phones do not print.', 'শুধু নির্দিষ্ট Admin Android phone থেকে print হয়; সেটি restaurant-এ চালু ও যুক্ত থাকতে হবে। Waiter-এর phone print করে না।'))]);
  parts.push([t('Common problems and solutions', 'সাধারণ সমস্যা ও সমাধান'), htmlTable([t('Problem', 'সমস্যা'), t('What to do', 'কী করবেন')], [[t('The page does not open', 'Page খুলছে না'), t('Check the internet connection, then refresh.', 'Internet দেখে refresh করুন।')], [t('Signed out unexpectedly', 'হঠাৎ sign out'), t('Sign in again. Sessions end automatically for safety.', 'আবার sign in করুন। নিরাপত্তার জন্য session নিজে শেষ হয়।')], [t('Something looks wrong', 'কিছু ভুল দেখাচ্ছে'), t('Take a screenshot and raise a support ticket.', 'Screenshot নিয়ে support ticket করুন।')]])]);
  parts.push([t('Security best practices', 'নিরাপত্তার নিয়ম'), step([t('Use a long password that you use nowhere else.', 'অন্য কোথাও ব্যবহার করেন না এমন লম্বা password দিন।'), t('Never share OTPs or passwords — eZentix will never ask for them.', 'OTP বা password কাউকে দেবেন না — eZentix কখনো চাইবে না।'), t('Sign out on shared computers.', 'অন্যের computer-এ ব্যবহার শেষে sign out করুন।')])]);
  parts.push([t('Password and account recovery', 'Password ও account ফেরত পাওয়া'), p(t('If you forget your password, contact eZentix support from your registered email or phone. We verify who you are before resetting access.', 'Password ভুলে গেলে নথিভুক্ত email বা phone থেকে eZentix support-এ যোগাযোগ করুন। Access ফেরানোর আগে আমরা পরিচয় যাচাই করি।'))]);
  parts.push([t('Support', 'Support'), p(t(`Raise a ticket in the Customer Portal (Support → New ticket) or contact ${process.env.SUPPORT_CONTACT || 'your eZentix contact'}.`, `Customer Portal-এ ticket করুন (Support → নতুন ticket) অথবা যোগাযোগ করুন: ${process.env.SUPPORT_CONTACT || 'আপনার eZentix contact'}।`))]);
  parts.push([t('Maintenance and warranty', 'রক্ষণাবেক্ষণ ও warranty'), p(d.warranty || t('As written in your quotation and agreement (see Documents in the Customer Portal).', 'আপনার quotation ও agreement-এ যেমন লেখা (Customer Portal-এর Documents দেখুন)।'))]);
  parts.push([t('Frequently asked questions', 'সাধারণ প্রশ্ন'), htmlTable([t('Question', 'প্রশ্ন'), t('Answer', 'উত্তর')], [[t('Can I add more features later?', 'পরে আরও feature যোগ করা যাবে?'), t('Yes. Raise a request in the portal; we estimate cost and time first.', 'হ্যাঁ। Portal-এ অনুরোধ করুন; আগে খরচ ও সময় হিসাব করি।')], [t('Who owns my data?', 'আমার data কার?'), t('Your business data belongs to you.', 'আপনার ব্যবসার data আপনারই।')]])]);
  return parts;
}

async function build(kind: string, pr: any, c: any, lang: 0 | 1) {
  const t = (en: string, bn: string) => (lang ? bn : en);
  const title = labelOf(DOC_KINDS.map((k) => [k[0], k[1]] as const), kind)[lang];
  const head = `<h1>${esc(title)}</h1><p><b>${esc(c.business_name || c.restaurant_name)}</b> · ${esc(pr.name)} (${esc(pr.code)})</p>`;
  if (kind === 'manual') {
    const parts = await manualHtml(pr, c, lang);
    const toc = `<h2>${esc(t('Contents', 'সূচিপত্র'))}</h2><ol>${parts.map(([h]) => `<li>${esc(h)}</li>`).join('')}</ol>`;
    return head + toc + parts.map(([h, body], i) => sec(i + 1, h, body)).join('');
  }
  if (kind === 'requirements') {
    const scope = await scopeRequirements(pr);
    const portal = await one('customer_requirements', { customer_id: c.id });
    const fromPortal = portal?.data ? REQ_SECTIONS.map((s) => {
      const rows = s.fields.filter((f) => portal.data?.[s.key]?.[f.key]).map((f) => [f.label[lang], String(portal.data[s.key][f.key])]);
      return rows.length ? `<h2>${esc(s.title[lang])}</h2>${htmlTable([t('Question', 'প্রশ্ন'), t('Answer', 'উত্তর')], rows)}` : '';
    }).join('') : '';
    return head + `<h2>${esc(t('Approved scope', 'অনুমোদিত পরিধি'))}</h2>` + htmlTable(['Code', t('Requirement', 'চাহিদা'), t('Priority', 'গুরুত্ব'), t('Acceptance', 'গ্রহণের শর্ত')], scope.map((r) => [r.code, r.title, r.priority ?? '', r.acceptance ?? ''])) + fromPortal;
  }
  if (kind === 'uat') {
    const scope = await scopeRequirements(pr);
    return head + p(t('Please test each line in the live system and tick Pass or Fail. Write what happened for anything that fails.', 'চালু system-এ প্রতিটি লাইন test করে Pass বা Fail দিন। Fail হলে কী হয়েছে লিখুন।'))
      + htmlTable(['#', t('What to check', 'কী দেখবেন'), t('Expected result', 'প্রত্যাশিত ফলাফল'), 'Pass / Fail', t('Notes', 'নোট')], scope.map((r, i) => [i + 1, r.title, r.acceptance || r.behavior || '', '☐ / ☐', '']))
      + `<p style="margin-top:18px">${esc(t('Tested by: ____________________   Date: ___________', 'Test করেছেন: ____________________   তারিখ: ___________'))}</p>`;
  }
  if (kind === 'handover') {
    const hand = await handoverChecklist(pr);
    const del = await deliveryChecklist(pr);
    const row = (i: any) => [i.label[lang], i.met ? '✓' : '✗', i.mandatory ? t('Required', 'বাধ্যতামূলক') : t('Recommended', 'সুপারিশ')];
    return head + `<h2>${esc(t('Development handover', 'Development handover'))}</h2>` + htmlTable([t('Item', 'বিষয়'), t('Done', 'হয়েছে'), t('Type', 'ধরন')], hand.map(row))
      + `<h2>${esc(t('Delivery', 'Delivery'))}</h2>` + htmlTable([t('Item', 'বিষয়'), t('Done', 'হয়েছে'), t('Type', 'ধরন')], del.map(row));
  }
  // completion
  const milestones = await find('milestones', { project_id: pr.id }, { sort: { id: 1 } });
  const tests = await find('test_cases', { project_id: pr.id }, { projection: { result: 1 } });
  const defects = await count('defects', { project_id: pr.id, status: { $ne: 'verified' } });
  return head + htmlTable([t('Item', 'বিষয়'), t('Result', 'ফলাফল')], [
    [t('Stage', 'ধাপ'), pr.stage], [t('Delivered on', 'Delivery'), pr.delivery?.delivery_date ?? '—'], [t('Version', 'Version'), pr.delivery?.version ?? '—'],
    [t('Milestones completed', 'শেষ milestone'), `${milestones.filter((m) => m.done).length} / ${milestones.length}`],
    [t('Tests passed', 'পাস করা test'), `${tests.filter((x) => x.result === 'pass').length} / ${tests.length}`], [t('Open defects', 'খোলা defect'), defects],
    [t('Pending issues', 'বাকি সমস্যা'), pr.delivery?.pending_issues ?? '—'],
  ]) + p(t('Thank you for working with eZentix Labs LLP. Support continues as agreed in your quotation.', 'eZentix Labs LLP-এর সঙ্গে কাজ করার জন্য ধন্যবাদ। Quotation অনুযায়ী support চলবে।'));
}

projectDocs.post('/projects/:id/documents', need('delivery.manage', 'project.manage'), h(async (req) => {
  const pr = await projectFor(req.user, req.params.id);
  const kind = pick<string>(req.body?.kind, DOC_KINDS.map((k) => [k[0], k[1]] as const), 'document');
  const [, label, category, visibility] = DOC_KINDS.find((k) => k[0] === kind)!;
  if (kind === 'manual' && !['ready_for_deployment', 'delivered'].includes(pr.stage)) throw bad('The user manual is generated after the release is approved (Ready for deployment or Delivered).', 'Release অনুমোদনের পরে user manual তৈরি হয়।');
  const lang: 0 | 1 = req.body?.lang === 'bn' ? 1 : 0;
  const c = await one('customers', { id: pr.customer_id });
  const html = await build(kind, pr, c, lang);
  const version = (await count('attachments', { customer_id: c.id, entity_type: 'generated', entity_id: pr.id, kind, lang: lang ? 'bn' : 'en' })) + 1;
  const titleLine = `<p class="muted">${esc(`Version ${version} · ${new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })}`)}</p>`;
  const pdf = await renderPdf(label[lang], titleLine + html);
  const key = `${c.id}/${randomUUID()}`;
  await storage.put(key, pdf, 'application/pdf');
  const filename = `${pr.code}-${kind}-v${version}${lang ? '-bn' : ''}.pdf`;
  const a = await insert('attachments', { customer_id: c.id, entity_type: 'generated', entity_id: pr.id, project_id: pr.id, kind, lang: lang ? 'bn' : 'en', filename, mime: 'application/pdf', size: pdf.length, storage_key: key, uploaded_by: req.user.id, category, visibility, version, title: label[lang] });
  await audit(req, 'document.generate', 'project', pr.id, { kind, version, attachment: a.id });
  await activity(c.id, 'document', `${label[0]} v${version} generated${visibility === 'customer' ? ' and shared with the customer' : ''}`, req.user.id);
  if (kind === 'manual') await emit('manual_available', c.id, { project: pr.name, reference: version }, `manual:${pr.id}:${version}:${lang}`);
  if (kind === 'uat') await emit('uat_instructions', c.id, { project: pr.name }, `uat:${pr.id}:${version}`);
  return { id: a.id, filename, version, visibility };
}));
projectDocs.get('/projects/:id/documents', h(async (req) => {
  const pr = await projectFor(req.user, req.params.id);
  return find('attachments', { entity_type: 'generated', entity_id: pr.id }, { sort: { id: -1 }, projection: { id: 1, filename: 1, kind: 1, lang: 1, version: 1, visibility: 1, uploaded_at: 1 } });
}));
/** Project links shown to the customer (website, admin panel, demo). Must be http(s); never put credentials in a link. */
projectDocs.put('/projects/:id/links', need('delivery.manage', 'project.manage'), h(async (req) => {
  const pr = await projectFor(req.user, req.params.id);
  const links = (Array.isArray(req.body?.links) ? req.body.links.slice(0, 10) : []).map((l: any) => {
    const url = String(l?.url ?? '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(url) || /[?&](pass|password|pwd|token|key)=/i.test(url) || /\/\/[^/]*:[^/]*@/.test(url)) throw bad('Links must be plain http(s) addresses without passwords or keys.', 'Link-এ password বা key ছাড়া সাধারণ http(s) ঠিকানা দিন।');
    return { label: String(l?.label ?? 'Link').slice(0, 80), url };
  });
  await (await import('../db')).update('projects', pr.id, { links, updated_at: new Date(), updated_by: req.user.id });
  await audit(req, 'project.links', 'project', pr.id, { links });
  if (links.length && pr.stage === 'delivered') await emit('site_live', pr.customer_id, { project: pr.name, detail: links[0].url }, `site_live:${pr.id}:${links[0].url}`);
  return { ok: true };
}));
export { idOf };
