/** Customer-facing wording: the 16 company stages in plain language, document categories and the knowledge base. */
import type { L } from './core';

export interface CustomerStage { title: L; text: L; who: 'customer' | 'team' | 'both' }
const s = (en: string, bn: string, ten: string, tbn: string, who: CustomerStage['who']): CustomerStage => ({ title: [en, bn], text: [ten, tbn], who });
/** Same order as shared/workflow.json and server/workflow.ts (the 16-stage company process). */
export const CUSTOMER_STAGES: CustomerStage[] = [
  s('Getting to know you', 'পরিচয়', 'We learn about your business.', 'আমরা আপনার ব্যবসা সম্পর্কে জানি।', 'team'),
  s('Interest confirmed', 'আগ্রহ নিশ্চিত', 'You told us you would like to go ahead.', 'আপনি এগোতে চান বলে জানিয়েছেন।', 'customer'),
  s('Meeting and visit', 'Meeting ও visit', 'We meet you and understand how you work today.', 'আমরা দেখা করে বুঝি আপনি এখন কীভাবে কাজ করেন।', 'both'),
  s('Requirements agreed', 'চাহিদা চূড়ান্ত', 'We write down exactly what you need and you confirm it.', 'আপনার যা লাগবে তা লিখে আপনার সম্মতি নিই।', 'both'),
  s('Proposal and price', 'প্রস্তাব ও দাম', 'We send you our solution and price.', 'আমরা সমাধান ও দাম পাঠাই।', 'team'),
  s('Price agreed', 'দাম চূড়ান্ত', 'You accept the quotation (we can discuss changes first).', 'আপনি quotation গ্রহণ করেন (আগে আলোচনা করা যায়)।', 'customer'),
  s('Agreement signed', 'Agreement স্বাক্ষর', 'The agreement is signed and recorded.', 'Agreement স্বাক্ষর করে লেখা হয়।', 'both'),
  s('Building your project', 'Project তৈরি', 'Our team builds your solution.', 'আমাদের দল আপনার সমাধান তৈরি করে।', 'team'),
  s('Quality checks', 'মান যাচাই', 'We test everything before showing you.', 'দেখানোর আগে আমরা সব test করি।', 'team'),
  s('Demonstration', 'Demo', 'We show you the working project.', 'আমরা চলমান project দেখাই।', 'both'),
  s('Your approval', 'আপনার অনুমোদন', 'You check it and tell us it is right (or what to fix).', 'আপনি দেখে জানান ঠিক আছে কিনা (বা কী ঠিক করতে হবে)।', 'customer'),
  s('Delivery and training', 'Delivery ও training', 'We go live, train your team and hand over the manual.', 'আমরা চালু করি, আপনার দলকে শেখাই ও manual দিই।', 'both'),
  s('Invoice and payment', 'Invoice ও payment', 'Invoices are issued and payments confirmed.', 'Invoice দেওয়া হয় ও payment নিশ্চিত হয়।', 'customer'),
  s('Support', 'Support', 'We help whenever you need us.', 'দরকার হলেই আমরা সাহায্য করি।', 'team'),
  s('Feedback', 'মতামত', 'You tell us how we did.', 'আমাদের কাজ কেমন হল জানান।', 'customer'),
  s('What next', 'এরপর কী', 'New ideas start a new project with the same care.', 'নতুন ভাবনা নিয়ে আবার একই যত্নে নতুন project শুরু হয়।', 'both'),
];

/** [key, label, customer may upload this category] */
export const DOC_CATEGORIES: [string, L, boolean][] = [
  ['company_profile', ['Company profile', 'কোম্পানির পরিচিতি'], true], ['requirement', ['Requirement documents', 'চাহিদার document'], true], ['crd', ['Requirement specification', 'চাহিদার specification'], false],
  ['proposal', ['Solution proposal', 'সমাধানের প্রস্তাব'], false], ['quotation', ['Quotation', 'Quotation'], false], ['agreement', ['Agreement / contract', 'Agreement / চুক্তি'], true],
  ['invoice', ['Invoice', 'Invoice'], false], ['receipt', ['Payment receipt', 'Payment receipt'], false], ['timeline', ['Project timeline', 'Project-এর সময়সূচি'], false],
  ['design', ['Design and branding', 'Design ও branding'], true], ['demo', ['Demo links', 'Demo link'], false], ['uat', ['UAT documents', 'UAT document'], true],
  ['training', ['Training documents', 'Training document'], false], ['manual', ['User manual', 'User manual'], false], ['delivery', ['Delivery documents', 'Delivery document'], false],
  ['warranty', ['Warranty / maintenance', 'Warranty / রক্ষণাবেক্ষণ'], false], ['support', ['Support documents', 'Support document'], true], ['other', ['Other attachments', 'অন্যান্য'], true],
];

export interface Article { key: string; title: L; body: L }
const a = (key: string, en: string, bn: string, ben: string, bbn: string): Article => ({ key, title: [en, bn], body: [ben, bbn] });
export const KNOWLEDGE_BASE: Article[] = [
  a('login', 'Signing in', 'Sign in করা', 'Use the email your invitation was sent to and the password you chose when you activated your account. If you cannot sign in, ask your eZentix contact to send a new invitation.', 'যে email-এ আমন্ত্রণ এসেছিল সেটি আর account চালুর সময় দেওয়া password ব্যবহার করুন। Sign in না হলে eZentix-কে নতুন আমন্ত্রণ পাঠাতে বলুন।'),
  a('password', 'Forgot or changing your password', 'Password ভুলে গেলে বা বদলাতে', 'Change it any time under Profile → Security. If you forgot it, ask eZentix to send a fresh invitation to the same email; your data stays as it is. We never ask for your password by phone, email or WhatsApp.', 'Profile → Security থেকে যেকোনো সময় বদলান। ভুলে গেলে একই email-এ নতুন আমন্ত্রণ চান; আপনার তথ্য যেমন আছে থাকবে। Phone, email বা WhatsApp-এ আমরা কখনো password চাই না।'),
  a('content', 'Updating your website content', 'Website-এর লেখা বদলানো', 'Send new text, prices or photos through Support → New ticket with the category “Data / reports”, or upload files in Documents. Your user manual explains anything you can change yourself.', 'নতুন লেখা, দাম বা ছবি Support → নতুন ticket (ধরন “Data / report”) দিয়ে পাঠান, অথবা Documents-এ upload করুন। নিজে কী বদলাতে পারবেন user manual-এ লেখা আছে।'),
  a('uploads', 'Uploading images and documents', 'ছবি ও document upload', 'Open Documents → Upload. PDF, JPG, PNG, WEBP, DOCX, XLSX, TXT and CSV up to 10 MB are accepted. Do not upload files containing passwords or bank PINs.', 'Documents → Upload খুলুন। ১০ MB পর্যন্ত PDF, JPG, PNG, WEBP, DOCX, XLSX, TXT ও CSV চলে। Password বা bank PIN আছে এমন file upload করবেন না।'),
  a('admin', 'Using your admin panel', 'আপনার admin panel ব্যবহার', 'After delivery, your user manual (Documents → User manual) explains your own admin panel step by step for the features you bought.', 'Delivery-র পর user manual (Documents → User manual) আপনার কেনা feature-গুলোর admin panel ধাপে ধাপে বোঝায়।'),
  a('orders', 'Orders and enquiries', 'Order ও enquiry', 'If your project includes online orders or enquiries, they appear in your own admin panel as described in your manual. Contact support if something does not arrive.', 'আপনার project-এ online order বা enquiry থাকলে তা manual অনুযায়ী আপনার admin panel-এ আসে। কিছু না এলে support-এ জানান।'),
  a('errors', 'Common problems', 'সাধারণ সমস্যা', 'Page not loading: check your internet and refresh. Signed out: sessions end after 7 days, sign in again. A file is refused: check its type and size. Still stuck? Raise a ticket with a screenshot.', 'Page আসছে না: internet দেখে refresh করুন। Sign out হয়ে গেছে: ৭ দিন পর session শেষ হয়, আবার sign in করুন। File নিচ্ছে না: ধরন ও আকার দেখুন। তবুও না হলে screenshot সহ ticket করুন।'),
  a('payments', 'Payments and receipts', 'Payment ও receipt', 'Where Billing shows a “Pay now” button you can pay an invoice online with PhonePe, and it is marked paid as soon as PhonePe confirms. You can also use the bank or UPI details printed on the invoice; that payment shows after our finance team verifies it. A screenshot alone does not confirm payment. Receipts appear under Billing.', 'Billing-এ “Payment করুন” বোতাম থাকলে PhonePe দিয়ে online-এ invoice-এর টাকা দিতে পারেন; PhonePe নিশ্চিত করলেই পরিশোধিত দেখায়। Invoice-এ ছাপা bank বা UPI-তেও দেওয়া যায়; তখন finance দল যাচাই করার পরে payment দেখায়। শুধু screenshot payment নিশ্চিত করে না। Receipt Billing-এ পাবেন।'),
  a('contact', 'Contacting support', 'Support-এ যোগাযোগ', 'Open Support → New ticket, choose a category and describe the problem. You can follow replies and reopen a resolved ticket if the problem returns.', 'Support → নতুন ticket খুলে ধরন বেছে সমস্যা লিখুন। উত্তর দেখতে পারবেন, সমস্যা ফিরলে সমাধান হওয়া ticket আবার খুলতে পারবেন।'),
];
