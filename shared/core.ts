/** Shared between server and web: labels, roles, permissions, form specs and validation. */
export type L = readonly [en: string, bn: string];
export type Opt = readonly [value: string, label: L];

const o = (v: string, en: string, bn: string): Opt => [v, [en, bn]];
export const labelOf = (opts: readonly Opt[], v: unknown): L =>
  opts.find((x) => x[0] === v)?.[1] ?? [String(v ?? ''), String(v ?? '')];

/* ---------------- roles and permissions ---------------- */
export const ROLES: Opt[] = [
  o('super_admin', 'Super Admin / Managing Partner', 'Super Admin / Managing Partner'),
  o('admin', 'Admin', 'Admin'),
  o('sales', 'Sales & Business Development', 'Sales ও Business Development'),
  o('presales', 'Pre-Sales / Client Relationship', 'Pre-Sales / Client Relationship'),
  o('pm', 'Project Manager', 'Project Manager'),
  o('tech_lead', 'Technical Lead', 'Technical Lead'),
  o('developer', 'Developer', 'Developer'),
  o('qa', 'QA Engineer', 'QA Engineer'),
  o('finance', 'Finance & Administration', 'Finance ও Administration'),
  o('support', 'Customer Support', 'Customer Support'),
];

export const PERMISSIONS: Opt[] = [
  o('customers.create', 'Create leads', 'Lead তৈরি'),
  o('customers.view_all', 'View all customers', 'সব গ্রাহক দেখা'),
  o('customers.edit', 'Edit customers', 'গ্রাহকের তথ্য বদলানো'),
  o('customers.assign', 'Assign employees', 'কর্মী নিযুক্ত করা'),
  o('visits.create', 'Record field visits', 'Field visit লেখা'),
  o('requirements.assess', 'Assess feasibility and hardware', 'Feasibility ও hardware যাচাই'),
  o('crd.manage', 'Prepare CRD', 'CRD তৈরি'),
  o('quotation.view', 'View quotations', 'Quotation দেখা'),
  o('quotation.manage', 'Prepare quotations', 'Quotation তৈরি'),
  o('agreement.manage', 'Record agreements', 'Agreement লেখা'),
  o('handover.manage', 'Sales-to-development handover', 'Development handover'),
  o('project.manage', 'Manage projects and tasks', 'Project ও task পরিচালনা'),
  o('task.update', 'Update assigned tasks', 'নিজের task update'),
  o('qa.manage', 'QA testing', 'QA testing'),
  o('acceptance.record', 'Record demo and acceptance', 'Demo ও acceptance লেখা'),
  o('change.manage', 'Manage change requests', 'Change request পরিচালনা'),
  o('delivery.manage', 'Delivery and training', 'Delivery ও training'),
  o('invoice.view', 'View invoices', 'Invoice দেখা'),
  o('invoice.manage', 'Create invoices and record payments', 'Invoice ও payment পরিচালনা'),
  o('ticket.manage', 'Support tickets', 'Support ticket'),
  o('feedback.record', 'Record customer feedback', 'গ্রাহকের মতামত লেখা'),
  o('reports.view', 'View reports and export', 'Report দেখা ও export'),
  o('dashboard.management', 'Company-wide dashboard', 'পুরো কোম্পানির dashboard'),
  o('employees.view', 'Employee profiles and performance', 'কর্মীর profile ও performance'),
  o('users.manage', 'Manage users', 'User পরিচালনা'),
  o('roles.manage', 'Configure roles and approvals', 'Role ও approval ঠিক করা'),
  o('audit.view', 'View audit log', 'Audit log দেখা'),
  o('sales.review', 'Review salesman visits and reassign sales customers', 'Salesman-এর visit review ও গ্রাহক পুনর্বণ্টন'),
  o('payments.view', 'View online payments', 'Online payment দেখা'),
  o('payments.manage', 'Refunds and payment settings', 'Refund ও payment setting'),
  o('products.manage', 'Manage products and prices', 'Product ও দাম পরিচালনা'),
  o('comms.manage', 'Communication center (email, WhatsApp, templates)', 'যোগাযোগ কেন্দ্র (email, WhatsApp, template)'),
];
const ALL = PERMISSIONS.map((p) => p[0]);
export const DEFAULT_ROLE_PERMS: Record<string, string[]> = {
  super_admin: ALL,
  admin: ALL.filter((p) => !['roles.manage', 'invoice.manage', 'payments.manage', 'qa.manage', 'requirements.assess'].includes(p)),
  sales: ['customers.create', 'customers.edit', 'visits.create', 'quotation.view', 'quotation.manage', 'agreement.manage', 'handover.manage', 'change.manage', 'feedback.record', 'reports.view'],
  presales: ['customers.create', 'customers.edit', 'visits.create', 'crd.manage', 'quotation.view', 'feedback.record', 'change.manage'],
  pm: ['customers.view_all', 'customers.edit', 'customers.assign', 'sales.review', 'visits.create', 'crd.manage', 'quotation.view', 'handover.manage', 'project.manage', 'task.update', 'acceptance.record', 'change.manage', 'delivery.manage', 'ticket.manage', 'feedback.record', 'reports.view', 'employees.view'],
  tech_lead: ['customers.view_all', 'requirements.assess', 'quotation.view', 'project.manage', 'task.update', 'qa.manage', 'change.manage', 'delivery.manage', 'ticket.manage', 'reports.view'],
  developer: ['task.update'],
  qa: ['task.update', 'qa.manage'],
  finance: ['customers.view_all', 'quotation.view', 'invoice.view', 'invoice.manage', 'payments.view', 'payments.manage', 'products.manage', 'reports.view'],
  support: ['customers.view_all', 'ticket.manage', 'delivery.manage', 'feedback.record', 'change.manage', 'reports.view'],
};

export const APPROVAL_TYPES: Opt[] = [
  o('crd_review', 'Requirement approval (internal)', 'চাহিদার ভেতরের অনুমোদন'),
  o('feasibility', 'Technical feasibility approval', 'Technical feasibility অনুমোদন'),
  o('quotation', 'Quotation approval', 'Quotation অনুমোদন'),
  o('discount', 'Discount / commercial exception', 'Discount / বিশেষ শর্ত'),
  o('agreement', 'Agreement approval', 'Agreement অনুমোদন'),
  o('handover', 'Development handover', 'Development handover'),
  o('change_request', 'Change request approval', 'Change request অনুমোদন'),
  o('release', 'Release approval', 'Release অনুমোদন'),
  o('delivery_acceptance', 'Delivery acceptance', 'Delivery গ্রহণ'),
  o('invoice', 'Invoice approval', 'Invoice অনুমোদন'),
];
export const DEFAULT_APPROVERS: Record<string, string[]> = {
  crd_review: ['super_admin', 'pm', 'tech_lead'], feasibility: ['tech_lead', 'super_admin'], quotation: ['super_admin'],
  discount: ['super_admin'], agreement: ['super_admin'], handover: ['super_admin', 'tech_lead'], change_request: ['super_admin'],
  release: ['tech_lead', 'super_admin'], delivery_acceptance: ['super_admin', 'pm'], invoice: ['super_admin'],
};

/* ---------------- statuses ---------------- */
export const LEAD_STATUS: Opt[] = [
  o('new', 'New', 'নতুন'), o('contacted', 'Contacted', 'যোগাযোগ হয়েছে'), o('interested', 'Interested', 'আগ্রহী'),
  o('meeting_scheduled', 'Meeting Scheduled', 'Meeting ঠিক হয়েছে'), o('site_visit_completed', 'Site Visit Completed', 'Site visit হয়েছে'),
  o('requirement_collection', 'Requirement Collection', 'চাহিদা সংগ্রহ'), o('proposal_pending', 'Proposal Pending', 'Proposal বাকি'),
  o('quotation_sent', 'Quotation Sent', 'Quotation পাঠানো হয়েছে'), o('negotiation', 'Negotiation', 'দরকষাকষি'),
  o('won', 'Won', 'পাওয়া গেছে'), o('lost', 'Lost', 'হাতছাড়া'), o('on_hold', 'On Hold', 'স্থগিত'),
];
export const PROJECT_STAGES: Opt[] = [
  o('not_started', 'Not Started', 'শুরু হয়নি'), o('planning', 'Planning', 'পরিকল্পনা'), o('development', 'Development', 'Development'),
  o('internal_testing', 'Internal Testing', 'ভেতরের testing'), o('customer_demo', 'Customer Demo', 'গ্রাহক demo'),
  o('customer_review', 'Customer Review', 'গ্রাহকের review'), o('revision', 'Revision', 'সংশোধন'), o('approved', 'Approved', 'অনুমোদিত'),
  o('ready_for_deployment', 'Ready for Deployment', 'Deploy-এর জন্য তৈরি'), o('delivered', 'Delivered', 'Delivery হয়েছে'),
  o('on_hold', 'On Hold', 'স্থগিত'), o('cancelled', 'Cancelled', 'বাতিল'),
];
export const CRD_STATUS: Opt[] = [
  o('draft', 'Draft', 'খসড়া'), o('internal_review', 'Internal Review', 'ভেতরের review'), o('feasibility_review', 'Technical Feasibility Review', 'Technical যাচাই'),
  o('customer_review', 'Customer Review', 'গ্রাহকের review'), o('approved', 'Customer Approved', 'গ্রাহক অনুমোদিত'), o('rejected', 'Rejected', 'বাতিল'),
  o('superseded', 'Replaced by revised version', 'নতুন version দিয়ে বদলানো'),
];
export const QUOTE_STATUS: Opt[] = [
  o('draft', 'Draft', 'খসড়া'), o('pending_approval', 'Pending Internal Approval', 'অনুমোদনের অপেক্ষায়'), o('approved', 'Approved', 'অনুমোদিত'),
  o('sent', 'Sent', 'পাঠানো হয়েছে'), o('viewed', 'Viewed', 'দেখেছেন'), o('negotiation', 'Negotiation', 'দরকষাকষি'),
  o('accepted', 'Accepted', 'গৃহীত'), o('rejected', 'Rejected', 'বাতিল'), o('expired', 'Expired', 'মেয়াদ শেষ'),
];
export const AGREEMENT_STATUS: Opt[] = [o('pending_approval', 'Pending Approval', 'অনুমোদনের অপেক্ষায়'), o('accepted', 'Signed / Accepted', 'স্বাক্ষরিত / গৃহীত'), o('rejected', 'Rejected', 'বাতিল')];
export const TASK_STATUS: Opt[] = [o('todo', 'To do', 'বাকি'), o('in_progress', 'In progress', 'চলছে'), o('blocked', 'Blocked', 'আটকে আছে'), o('done', 'Done', 'শেষ')];
export const PRIORITY: Opt[] = [o('critical', 'Critical', 'অত্যন্ত জরুরি'), o('high', 'High', 'বেশি'), o('medium', 'Medium', 'মাঝারি'), o('low', 'Low', 'কম')];
export const TEST_RESULT: Opt[] = [o('not_run', 'Not run', 'চালানো হয়নি'), o('pass', 'Pass', 'সফল'), o('fail', 'Fail', 'ব্যর্থ'), o('blocked', 'Blocked', 'আটকে আছে')];
export const DEFECT_STATUS: Opt[] = [o('open', 'Open', 'খোলা'), o('fixed', 'Fixed, awaiting retest', 'ঠিক করা, retest বাকি'), o('verified', 'Verified', 'যাচাই হয়েছে')];
export const CR_STATUS: Opt[] = [
  o('raised', 'Raised', 'অনুরোধ এসেছে'), o('scope_review', 'Scope reviewed', 'পরিধি দেখা হয়েছে'), o('feasibility', 'Feasibility checked', 'Feasibility দেখা হয়েছে'),
  o('estimated', 'Cost and time estimated', 'খরচ ও সময় হিসাব'), o('pending_approval', 'Management approval pending', 'Management অনুমোদন বাকি'),
  o('customer_review', 'Revised proposal with customer', 'গ্রাহকের কাছে সংশোধিত প্রস্তাব'), o('customer_approved', 'Customer approved', 'গ্রাহক অনুমোদিত'),
  o('in_development', 'In development', 'Development চলছে'), o('qa_verified', 'QA verified', 'QA যাচাই হয়েছে'), o('accepted', 'Accepted by customer', 'গ্রাহক গ্রহণ করেছেন'), o('rejected', 'Rejected', 'বাতিল'),
];
export const INVOICE_STATUS: Opt[] = [o('draft', 'Draft', 'খসড়া'), o('pending_approval', 'Pending approval', 'অনুমোদনের অপেক্ষায়'), o('issued', 'Issued', 'ইস্যু হয়েছে'), o('cancelled', 'Cancelled', 'বাতিল')];
export const PAYMENT_STATUS: Opt[] = [o('unpaid', 'Unpaid', 'অপরিশোধিত'), o('partial', 'Partially Paid', 'আংশিক পরিশোধ'), o('paid', 'Paid', 'পরিশোধিত'), o('overdue', 'Overdue', 'বকেয়া'), o('cancelled', 'Cancelled', 'বাতিল')];
export const TICKET_STATUS: Opt[] = [o('open', 'Open', 'খোলা'), o('assigned', 'Assigned', 'দায়িত্ব দেওয়া'), o('in_progress', 'In Progress', 'চলছে'), o('waiting_customer', 'Waiting for Customer', 'গ্রাহকের অপেক্ষায়'), o('escalated', 'Escalated', 'Escalate করা'), o('resolved', 'Resolved', 'সমাধান হয়েছে'), o('closed', 'Closed', 'বন্ধ')];
export const TICKET_FLOW: Record<string, string[]> = {
  open: ['assigned', 'in_progress', 'escalated'], assigned: ['in_progress', 'waiting_customer', 'escalated', 'resolved'],
  in_progress: ['waiting_customer', 'escalated', 'resolved'], waiting_customer: ['in_progress', 'escalated', 'resolved'],
  escalated: ['in_progress', 'waiting_customer', 'resolved'], resolved: ['closed', 'in_progress'], closed: [],
};
export const ANDROID_STATUS: Opt[] = [
  o('not_assessed', 'Not Assessed', 'যাচাই হয়নি'), o('pending_device_info', 'Pending Device Information', 'Device-এর তথ্য বাকি'),
  o('pending_test', 'Pending Compatibility Test', 'Compatibility test বাকি'), o('compatible', 'Compatible', 'Compatible'),
  o('not_compatible', 'Not Compatible', 'Compatible নয়'), o('alternative_required', 'Alternative Required', 'বিকল্প ব্যবস্থা লাগবে'),
];
export const PRINTER_COMPAT: Opt[] = [o('pending_validation', 'Pending Technical Validation', 'Technical যাচাই বাকি'), o('compatible', 'Compatible (tested)', 'Compatible (test করা)'), o('not_compatible', 'Not Compatible', 'Compatible নয়')];
export const FEASIBILITY: Opt[] = [o('not_assessed', 'Not assessed', 'যাচাই হয়নি'), o('implemented', 'Implemented', 'আগেই আছে'), o('configurable', 'Configurable', 'Configure করা যাবে'), o('custom', 'Custom work', 'নতুন বানাতে হবে'), o('not_feasible', 'Not feasible', 'সম্ভব নয়')];
export const COMPLEXITY: Opt[] = [o('low', 'Low', 'কম'), o('medium', 'Medium', 'মাঝারি'), o('high', 'High', 'বেশি')];
export const EXTRA_COST: Opt[] = [o('unknown', 'Not decided', 'ঠিক হয়নি'), o('no', 'No', 'না'), o('yes', 'Yes', 'হ্যাঁ')];
export const REQ_APPROVAL: Opt[] = [o('pending', 'Pending', 'বাকি'), o('approved', 'Approved', 'অনুমোদিত'), o('rejected', 'Rejected', 'বাতিল')];
export const NEED: Opt[] = [o('required', 'Required', 'লাগবে'), o('not_required', 'Not Required', 'লাগবে না'), o('future', 'Future Requirement', 'ভবিষ্যতে লাগবে')];

export const MODULES: Opt[] = [
  o('qr_ordering', 'Customer QR Ordering', 'QR দিয়ে order'), o('table', 'Table Management', 'Table পরিচালনা'), o('waiter', 'Waiter Management', 'Waiter পরিচালনা'),
  o('kds', 'Kitchen Display / KOT', 'Kitchen Display / KOT'), o('pos', 'POS Billing', 'POS Billing'), o('takeaway', 'Takeaway Orders', 'Takeaway order'),
  o('online', 'Online Orders', 'Online order'), o('delivery', 'Home Delivery', 'Home delivery'), o('rider', 'Rider Management', 'Rider পরিচালনা'),
  o('inventory', 'Inventory Management', 'Inventory'), o('purchase', 'Purchase Management', 'কেনাকাটা'), o('supplier', 'Supplier Management', 'Supplier'),
  o('recipe', 'Recipe Management', 'Recipe'), o('ingredient', 'Ingredient Tracking', 'উপকরণের হিসাব'), o('expense', 'Expense Management', 'খরচের হিসাব'),
  o('staff', 'Staff Management', 'Staff পরিচালনা'), o('roles', 'Role and Permission Management', 'Role ও permission'), o('reports', 'Reports and Analytics', 'Report ও বিশ্লেষণ'),
  o('multi_outlet', 'Multiple Outlet Management', 'একাধিক outlet'), o('loyalty', 'Customer Loyalty', 'Loyalty'), o('offers', 'Offers and Discounts', 'Offer ও discount'),
  o('payments', 'Payment Integration', 'Payment integration'), o('cash', 'Cash Management', 'Cash হিসাব'), o('gst', 'GST / Accounting Requirements', 'GST / হিসাব'),
];

/* ---------------- form specs ---------------- */
export type FieldType = 'text' | 'textarea' | 'number' | 'date' | 'datetime' | 'select' | 'tri' | 'phone' | 'email' | 'url' | 'pin';
export interface Field { key: string; label: L; type: FieldType; required?: boolean; options?: readonly Opt[]; showIf?: { key: string; in: string[] } }
const f = (key: string, en: string, bn: string, type: FieldType = 'text', extra: Partial<Field> = {}): Field => ({ key, label: [en, bn], type, ...extra });
const req = { required: true };
export const TRI: Opt[] = [o('yes', 'Yes', 'হ্যাঁ'), o('no', 'No', 'না'), o('not_sure', 'Not Sure', 'নিশ্চিত নই')];
export const LEAD_SOURCE: Opt[] = [o('field', 'Field visit', 'Field visit'), o('referral', 'Referral', 'পরিচিতের মাধ্যমে'), o('website', 'Website', 'Website'), o('phone', 'Phone call', 'Phone'), o('whatsapp', 'WhatsApp', 'WhatsApp'), o('social', 'Social media', 'Social media'), o('other', 'Other', 'অন্যান্য')];

/** Business categories. The Salesman Portal shows discovery questions for the chosen category (shared/playbook.ts). */
export const BUSINESS_CATEGORIES: Opt[] = [
  o('restaurant', 'Restaurant / Food business', 'Restaurant / খাবারের ব্যবসা'), o('retail', 'Retail shop', 'খুচরো দোকান'),
  o('healthcare', 'Healthcare / Clinic / Pharmacy', 'স্বাস্থ্য / Clinic / ওষুধের দোকান'), o('education', 'Education / Coaching', 'শিক্ষা / Coaching'),
  o('manufacturing', 'Manufacturing / Workshop', 'উৎপাদন / কারখানা'), o('service', 'Service business', 'Service-এর ব্যবসা'), o('other', 'Other', 'অন্যান্য'),
];
export const INTERESTED_SERVICES: Opt[] = [
  o('zen_os', 'Zen OS restaurant system', 'Zen OS restaurant system'), o('billing', 'Billing / POS software', 'Billing / POS software'), o('website', 'Website', 'Website'),
  o('mobile_app', 'Mobile app', 'Mobile app'), o('custom_software', 'Custom software', 'Custom software'), o('not_sure', 'Not sure yet', 'এখনো ঠিক হয়নি'),
];

export const CUSTOMER_FIELDS: Field[] = [
  f('business_name', 'Customer / business name', 'গ্রাহক / ব্যবসার নাম', 'text', req), f('restaurant_name', 'Restaurant name', 'Restaurant-এর নাম', 'text', req),
  f('owner_name', 'Owner name', 'মালিকের নাম'), f('contact_person', 'Contact person', 'যোগাযোগের ব্যক্তি'),
  f('phone', 'Primary phone', 'প্রধান phone', 'phone', req), f('phone2', 'Secondary phone', 'দ্বিতীয় phone', 'phone'), f('email', 'Email', 'Email', 'email'),
  f('address', 'Full address', 'পুরো ঠিকানা', 'textarea'), f('city', 'City', 'শহর', 'text', req), f('district', 'District', 'জেলা'), f('state', 'State', 'রাজ্য'), f('pin', 'PIN code', 'PIN code', 'pin'),
  f('maps_url', 'Google Maps link', 'Google Maps link', 'url'), f('business_type', 'Business type', 'ব্যবসার ধরন'),
  f('business_category', 'Business category', 'ব্যবসার বিভাগ', 'select', { options: BUSINESS_CATEGORIES }), f('interested_service', 'Interested in', 'কীসে আগ্রহী', 'select', { options: INTERESTED_SERVICES }),
  f('outlets', 'Number of outlets', 'Outlet সংখ্যা', 'number'), f('daily_orders', 'Approximate daily orders', 'দিনে আনুমানিক order', 'number'),
  f('current_system', 'Current restaurant system', 'এখনকার system'), f('problems', 'Current operational problems', 'এখনকার সমস্যা', 'textarea'),
  f('discovered_how', 'How they discovered Zen OS', 'Zen OS-এর কথা কীভাবে জানলেন'), f('lead_source', 'Lead source', 'Lead-এর উৎস', 'select', { options: LEAD_SOURCE, required: true }),
  f('followup_date', 'Follow-up date', 'Follow-up-এর তারিখ', 'date'), f('notes', 'Notes', 'নোট', 'textarea'),
];

export interface Section { key: string; title: L; hint?: L; fields: Field[] }
const WANTS = { key: 'wants_android_print', in: ['yes', 'not_sure'] };
/** Restaurant-only questions: shown (and required) when the business category is restaurant or not recorded, as before. */
const FOOD = { key: 'business_kind', in: ['', 'restaurant'] };
export const VISIT_SECTIONS: Section[] = [
  { key: 'info', title: ['Visit information', 'Visit-এর তথ্য'], fields: [
    f('visit_at', 'Visit date and time', 'Visit-এর তারিখ ও সময়', 'datetime', req),
    f('visit_type', 'Visit type', 'Visit-এর ধরন', 'select', { required: true, options: [o('first', 'First Visit', 'প্রথম visit'), o('followup', 'Follow-up', 'Follow-up'), o('existing', 'Existing Customer', 'পুরনো গ্রাহক')] }),
    f('purpose', 'Visit purpose', 'আসার উদ্দেশ্য', 'text', req),
    f('result', 'Visit result', 'Visit-এর ফলাফল', 'select', { required: true, options: [o('interested', 'Interested', 'আগ্রহী'), o('requirements', 'Requirements collected', 'চাহিদা নেওয়া হয়েছে'), o('meeting', 'Meeting scheduled', 'Meeting ঠিক হয়েছে'), o('followup', 'Needs follow-up', 'Follow-up লাগবে'), o('not_interested', 'Not interested', 'আগ্রহী নন')] }),
    f('next_followup', 'Next follow-up date', 'পরের follow-up-এর তারিখ', 'date', { required: true, showIf: { key: 'result', in: ['followup', 'meeting'] } }),
    f('notes', 'Customer meeting notes', 'আলোচনার নোট', 'textarea', req),
    f('concerns', 'Customer concerns', 'গ্রাহকের উদ্বেগ', 'textarea'),
  ] },
  { key: 'profile', title: ['Restaurant business profile', 'Restaurant-এর ব্যবসার বিবরণ'], fields: [
    f('business_kind', 'Business category', 'ব্যবসার বিভাগ', 'select', { options: BUSINESS_CATEGORIES }),
    f('category', 'Restaurant category', 'Restaurant-এর ধরন', 'text', req), f('outlets', 'Number of outlets', 'Outlet সংখ্যা', 'number', req),
    f('tables', 'Number of tables', 'Table সংখ্যা', 'number', { showIf: FOOD }), f('daily_orders', 'Approximate daily orders', 'দিনে আনুমানিক order', 'number'), f('peak_hours', 'Peak operating hours', 'ব্যস্ত সময়'),
    f('dine_in', 'Dine-in', 'বসে খাওয়া', 'tri', { ...req, showIf: FOOD }), f('takeaway', 'Takeaway', 'Takeaway', 'tri', { ...req, showIf: FOOD }),
    f('online_orders', 'Online orders', 'Online order', 'tri', { ...req, showIf: FOOD }), f('home_delivery', 'Home delivery', 'Home delivery', 'tri', { ...req, showIf: FOOD }),
    f('order_method', 'Current order-taking method', 'এখন order কীভাবে নেন'), f('billing_method', 'Current billing method', 'এখন bill কীভাবে করেন'),
    f('inventory_process', 'Current inventory process', 'Inventory কীভাবে রাখেন'), f('kitchen_comm', 'Kitchen communication', 'Kitchen-এ খবর যায় কীভাবে', 'text', { showIf: FOOD }),
    f('staff_process', 'Staff management', 'Staff পরিচালনা কীভাবে'), f('difficulties', 'Main operational difficulties', 'প্রধান সমস্যা', 'textarea', req),
  ] },
  { key: 'tech', title: ['Current technology', 'এখনকার প্রযুক্তি'], hint: ['Record what the customer really has. A desktop is not required by default.', 'গ্রাহকের যা আছে তাই লিখুন। Desktop থাকতেই হবে এমন ধরে নেবেন না।'], fields: [
    f('has_desktop', 'Desktop computer?', 'Desktop computer আছে?', 'tri', req), f('has_laptop', 'Laptop?', 'Laptop আছে?', 'tri', req), f('has_android', 'Android phone?', 'Android phone আছে?', 'tri', req),
    f('device_count', 'Devices available', 'কয়টি device আছে', 'number'), f('os', 'Operating systems', 'Operating system'), f('ram', 'Available RAM', 'RAM কত'), f('storage', 'Available storage', 'Storage কত'),
    f('device_shared', 'Is the device shared?', 'Device কি অন্য কাজেও ব্যবহার হয়?', 'tri'), f('internet_stable', 'Stable internet?', 'Internet স্থিতিশীল?', 'tri', req), f('wifi', 'Wi-Fi available?', 'Wi-Fi আছে?', 'tri'), f('lan', 'Local network?', 'Local network আছে?', 'tri'),
    f('admin_location', 'Where will the main admin device be?', 'মূল admin device কোথায় থাকবে?'), f('tech_notes', 'Technology notes', 'প্রযুক্তি সংক্রান্ত নোট', 'textarea'),
  ] },
  { key: 'printing', title: ['Printing and hardware', 'Printing ও hardware'], hint: ['No printer is assumed compatible. Every model is marked Pending Technical Validation.', 'কোনো printer compatible ধরে নেওয়া হয় না। প্রতিটি model “Technical যাচাই বাকি” থাকবে।'], fields: [
    f('printer_count', 'Number of printers', 'Printer সংখ্যা', 'number', req), f('print_software', 'Current printing software', 'এখনকার printing software'), f('print_format', 'Required print format', 'কেমন print লাগবে'),
    f('kitchen_sections', 'Number of kitchen sections', 'Kitchen-এর অংশ কয়টি', 'number'), f('auto_kot', 'Automatic KOT?', 'নিজে থেকে KOT print লাগবে?', 'tri'), f('bill_print', 'Bill printing?', 'Bill print লাগবে?', 'tri'),
    f('duplicate_print', 'Duplicate print?', 'Duplicate print লাগবে?', 'tri'), f('reprint_permission', 'Who may reprint?', 'কে আবার print করতে পারবেন?'), f('print_fallback', 'If the printer fails, what then?', 'Printer খারাপ হলে কী হবে?', 'textarea'),
  ] },
  { key: 'android', title: ['Printing from Android phones', 'Android phone থেকে printing'], hint: ['One designated Admin Android device is the planned printer server. Waiter phones are never printer servers and never claim print jobs. This is not yet confirmed as production-ready.', 'একটি নির্দিষ্ট Admin Android device-ই printer server হবে। Waiter-এর phone কখনো printer server নয়, print job নেয়ও না। এটি এখনো production-ready বলে নিশ্চিত নয়।'], fields: [
    f('wants_android_print', 'Wants printing from Android phones?', 'Android থেকে print চান?', 'tri', req),
    f('admin_device', 'Which phone will be the main Admin device?', 'কোন phone মূল Admin device হবে?', 'text', { showIf: WANTS, required: true }),
    f('android_model', 'Admin device brand and model', 'Admin device-এর brand ও model', 'text', { showIf: WANTS }), f('android_version', 'Android version', 'Android version', 'text', { showIf: WANTS }),
    f('kot_printer', 'Which printer gets the KOT?', 'KOT কোন printer-এ যাবে?', 'text', { showIf: WANTS }), f('bill_printer', 'Which printer gets the bill?', 'Bill কোন printer-এ যাবে?', 'text', { showIf: WANTS }),
    f('admin_stays', 'Will the admin device stay at the restaurant?', 'Admin device কি restaurant-এই থাকবে?', 'tri', { showIf: WANTS }), f('usb_otg', 'USB OTG available?', 'USB OTG আছে?', 'tri', { showIf: WANTS }),
    f('need_lan', 'LAN / Wi-Fi printing needed?', 'LAN / Wi-Fi printing লাগবে?', 'tri', { showIf: WANTS }), f('need_bluetooth', 'Bluetooth printing needed?', 'Bluetooth printing লাগবে?', 'tri', { showIf: WANTS }),
    f('admin_offline', 'If the admin phone is offline, what should happen?', 'Admin phone offline হলে কী হবে?', 'textarea', { showIf: WANTS }), f('printer_disconnected', 'If the printer disconnects, what should happen?', 'Printer বিচ্ছিন্ন হলে কী হবে?', 'textarea', { showIf: WANTS }),
  ] },
];

export const PRINTER_FIELDS: Field[] = [
  f('purpose', 'Purpose', 'কাজ', 'select', { required: true, options: [o('kitchen', 'Kitchen', 'Kitchen'), o('counter', 'Counter', 'Counter'), o('billing', 'Billing', 'Billing'), o('other', 'Other', 'অন্যান্য')] }),
  f('brand', 'Brand', 'Brand'), f('model', 'Exact model (write “unknown” if not known)', 'সঠিক model (না জানলে “unknown”)', 'text', req),
  f('connection', 'Connection', 'সংযোগ', 'select', { required: true, options: [o('usb', 'USB', 'USB'), o('lan', 'LAN', 'LAN'), o('wifi', 'Wi-Fi', 'Wi-Fi'), o('bluetooth', 'Bluetooth', 'Bluetooth'), o('unknown', 'Not sure', 'নিশ্চিত নই')] }),
  f('paper', 'Paper width', 'কাগজের চওড়া', 'select', { required: true, options: [o('58', '58 mm', '58 mm'), o('80', '80 mm', '80 mm'), o('other', 'Other', 'অন্যান্য')] }),
  f('location', 'Printer location', 'Printer কোথায়'), f('computer_link', 'Current computer connection', 'এখন কোন computer-এ যুক্ত'),
];

export const MODULE_FIELDS: Field[] = [
  f('need', 'Needed?', 'লাগবে?', 'select', { options: NEED, required: true }), f('priority', 'Priority', 'গুরুত্ব', 'select', { options: PRIORITY, showIf: { key: 'need', in: ['required', 'future'] }, required: true }),
  ...(['explanation:Customer explanation:গ্রাহকের ব্যাখ্যা', 'problem:Business problem it solves:কোন সমস্যা মেটাবে', 'behavior:Expected behaviour:কীভাবে কাজ করা চাই', 'acceptance:Acceptance criteria:গ্রহণের শর্ত'].map((s) => {
    const [k, en, bn] = s.split(':'); return f(k, en, bn, 'textarea', { showIf: { key: 'need', in: ['required', 'future'] } });
  })),
];

export const CUSTOM_REQ_FIELDS: Field[] = [
  f('title', 'Requirement title', 'চাহিদার শিরোনাম', 'text', req), f('description', 'Detailed description', 'বিস্তারিত বিবরণ', 'textarea', req), f('business_reason', 'Business reason', 'ব্যবসায়িক কারণ', 'textarea'),
  f('priority', 'Priority', 'গুরুত্ব', 'select', { options: PRIORITY, required: true }), f('module_key', 'Module', 'Module', 'select', { options: MODULES }),
  f('feature_type', 'Feature type', 'Feature-এর ধরন', 'select', { options: [o('standard', 'Standard Feature', 'Standard feature'), o('custom', 'Custom Feature', 'Custom feature')], required: true }),
  f('required_by', 'Required by date', 'কবের মধ্যে লাগবে', 'date'), f('acceptance', 'Acceptance criteria', 'গ্রহণের শর্ত', 'textarea'),
  f('customer_notes', 'Customer notes', 'গ্রাহকের কথা', 'textarea'),
];

export const TICKET_CATEGORY: Opt[] = [o('ordering', 'Ordering', 'Ordering'), o('billing', 'Billing', 'Billing'), o('printing', 'Printing', 'Printing'), o('kitchen', 'Kitchen display', 'Kitchen display'), o('login', 'Login / access', 'Login / access'), o('data', 'Data / reports', 'Data / report'), o('training', 'How-to / training', 'ব্যবহার শেখা'), o('other', 'Other', 'অন্যান্য')];
export const PAY_METHOD: Opt[] = [o('cash', 'Cash', 'নগদ'), o('bank', 'Bank transfer', 'Bank transfer'), o('upi', 'UPI', 'UPI'), o('cheque', 'Cheque', 'Cheque'), o('gateway', 'Payment gateway', 'Payment gateway'), o('other', 'Other', 'অন্যান্য')];
export const CONFIRM_METHOD: Opt[] = [o('signed_document', 'Signed document', 'স্বাক্ষরিত document'), o('email', 'Written email', 'লিখিত email'), o('in_person', 'Signed in person', 'সামনাসামনি স্বাক্ষর'), o('message', 'Written message from official number', 'Official number থেকে লিখিত message')];
export const QUOTE_ITEM_KIND: Opt[] = [o('module', 'Zen OS module', 'Zen OS module'), o('custom', 'Custom feature', 'Custom feature'), o('hardware', 'Hardware', 'Hardware'), o('implementation', 'Implementation charge', 'Implementation charge'), o('recurring', 'Recurring charge', 'নিয়মিত charge'), o('optional', 'Optional service', 'ঐচ্ছিক service')];

/* ---------------- validation ---------------- */
export const isVisible = (field: Field, data: Record<string, unknown>) => !field.showIf || field.showIf.in.includes(String(data[field.showIf.key] ?? ''));
export type FieldErrors = Record<string, 'required' | 'invalid' | 'too_long'>;

export function validate(fields: readonly Field[], input: Record<string, unknown> | undefined, opts: { partial?: boolean } = {}) {
  const src = input ?? {};
  const data: Record<string, string | number | null> = {};
  const errors: FieldErrors = {};
  for (const fd of fields) {
    if (!isVisible(fd, src)) continue;
    if (opts.partial && !(fd.key in src)) continue;
    let v = src[fd.key];
    if (typeof v === 'string') v = v.trim();
    if (v === undefined || v === null || v === '') {
      if (fd.required && !opts.partial) errors[fd.key] = 'required';
      else if (fd.key in src) data[fd.key] = null;
      continue;
    }
    if (typeof v !== 'string' && typeof v !== 'number') { errors[fd.key] = 'invalid'; continue; }
    const s = String(v);
    if (s.length > (fd.type === 'textarea' ? 5000 : 300)) { errors[fd.key] = 'too_long'; continue; }
    let ok = true;
    if (fd.type === 'number') { const n = Number(v); ok = Number.isFinite(n) && n >= 0 && n <= 1e9; if (ok) { data[fd.key] = n; continue; } }
    else if (fd.type === 'date') ok = isDate(s);
    else if (fd.type === 'datetime') ok = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && isDate(s.slice(0, 10));
    else if (fd.type === 'select') ok = !!fd.options?.some((x) => x[0] === s);
    else if (fd.type === 'tri') ok = ['yes', 'no', 'not_sure'].includes(s);
    else if (fd.type === 'phone') ok = /^\+?[0-9 ()-]{7,18}$/.test(s) && s.replace(/\D/g, '').length >= 7;
    else if (fd.type === 'email') ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
    else if (fd.type === 'url') ok = /^https?:\/\/[^\s]+$/i.test(s);
    else if (fd.type === 'pin') ok = /^\d{6}$/.test(s);
    if (!ok) errors[fd.key] = 'invalid'; else data[fd.key] = s;
  }
  return { data, errors };
}
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/** Refuses obvious passwords, OTPs, PINs, keys and card numbers typed into free text. */
export function containsCredential(value: unknown): boolean {
  if (typeof value === 'string') {
    if (/\b(otp|cvv|upi[\s-]*pin|atm[\s-]*pin|password|passwd|pwd|secret[\s_-]*key|api[\s_-]*key)\b\s*(is|:|=|-)\s*\S+/i.test(value)) return true;
    for (const m of value.match(/(?<![\d+])(?:\d[ -]?){12,18}\d(?!\d)/g) ?? []) {
      const d = m.replace(/\D/g, '');
      let sum = 0;
      for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
      if (d.length >= 13 && d.length <= 19 && sum % 10 === 0 && !/^0+$/.test(d)) return true;
    }
    return false;
  }
  if (value && typeof value === 'object') return Object.values(value).some(containsCredential);
  return false;
}

/* ---------------- visit form ---------------- */
export interface VisitData {
  info?: Record<string, unknown>; profile?: Record<string, unknown>; tech?: Record<string, unknown>; printing?: Record<string, unknown>; android?: Record<string, unknown>;
  printers?: Record<string, unknown>[]; modules?: Record<string, Record<string, unknown>>; custom?: Record<string, unknown>[];
}
export interface Missing { section: string; index?: number | string; field: string; label: L; problem: string }
export function visitProblems(d: VisitData): Missing[] {
  const out: Missing[] = [];
  const add = (section: string, fields: readonly Field[], data: Record<string, unknown> | undefined, index?: number | string) => {
    for (const [k, problem] of Object.entries(validate(fields, data).errors)) out.push({ section, index, field: k, problem, label: fields.find((x) => x.key === k)!.label });
  };
  for (const s of VISIT_SECTIONS) add(s.key, s.fields, d[s.key as 'info']);
  const count = Number(d.printing?.printer_count ?? 0);
  const printers = d.printers ?? [];
  if (count > 0 && printers.length < count) out.push({ section: 'printing', field: 'printers', problem: 'required', label: [`Add a record for each of the ${count} printers`, `${count}টি printer-এর প্রতিটির তথ্য যোগ করুন`] });
  printers.forEach((p, i) => add('printing', PRINTER_FIELDS, p, i));
  const chosen = Object.entries(d.modules ?? {}).filter(([, m]) => m?.need);
  for (const [k, m] of chosen) add('modules', MODULE_FIELDS, m, k);
  if (!chosen.some(([, m]) => m.need === 'required') && !(d.custom ?? []).length && d.info?.result === 'requirements')
    out.push({ section: 'modules', field: 'modules', problem: 'required', label: ['Select at least one required module or add a requirement', 'অন্তত একটি দরকারি module বা চাহিদা দিন'] });
  (d.custom ?? []).forEach((c, i) => add('custom', CUSTOM_REQ_FIELDS, c, i));
  return out;
}

/* ---------------- money ---------------- */
export interface LineItem { kind: string; desc: string; qty: number; unit_price: number }
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function totals(items: LineItem[], discount: number, taxRate: number) {
  const sum = (pred: (i: LineItem) => boolean) => round2(items.filter(pred).reduce((a, i) => a + i.qty * i.unit_price, 0));
  const subtotal = sum((i) => i.kind !== 'recurring' && i.kind !== 'optional');
  const taxable = round2(Math.max(0, subtotal - discount));
  const tax = round2((taxable * taxRate) / 100);
  return { subtotal, discount: round2(discount), taxable, tax, total: round2(taxable + tax), recurring: sum((i) => i.kind === 'recurring'), optional: sum((i) => i.kind === 'optional') };
}
