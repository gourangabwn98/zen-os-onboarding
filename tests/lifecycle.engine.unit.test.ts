/** Pure checks of the next-action / journey engine (shared/lifecycle.ts). No database: `npx vitest run tests/lifecycle.engine.unit.test.ts` */
import { describe, expect, it } from 'vitest';
import { compareActions, journey, nextAction, STAGE_KEYS, TASK_CATEGORIES, type Snapshot } from '../shared/lifecycle';
import { DISCOVERY, HELP, STAGE_GUIDE, discoveryFields } from '../shared/playbook';
import { stepProblems, type PortalData } from '../shared/salesportal';
import { visitProblems } from '../shared/core';
import { portalVisit } from './fixtures';

const SALES = new Set(['customers.create', 'customers.edit', 'visits.create', 'quotation.view', 'quotation.manage', 'agreement.manage', 'handover.manage']);
const PRESALES = new Set(['customers.create', 'visits.create', 'crd.manage', 'quotation.view']);
const base = (over: Partial<Snapshot> = {}): Snapshot => ({
  today: '2026-12-18', customer: { id: 7, name: 'Cafe X', status: 'new', is_customer: false, cycle: 1, assigned_to: 1 },
  myDraft: null, lastVisit: null, visitsSubmitted: 0, contacted: false, followups: [], crd: null, quote: null, agreement: null, project: null,
  invoices: { issued: 0, outstanding: false, paid: false }, openTickets: 0, feedback: 0, ...over,
});
const key = (s: Partial<Snapshot>, perms = SALES) => nextAction(base(s), perms).key;
const afterVisit = { contacted: true, visitsSubmitted: 1, customer: { ...base().customer, status: 'site_visit_completed' } };

describe('next best action follows the real lifecycle', () => {
  it('walks a customer from new lead to after-sales support', () => {
    expect(key({})).toBe('first_contact');
    expect(key({ contacted: true })).toBe('start_visit');
    expect(key({ contacted: true, myDraft: { id: 3, percent: 40, review_status: 'not_submitted' } })).toBe('continue_visit');
    expect(key({ ...afterVisit, lastVisit: { id: 3, review_status: 'pending', submitted_at: null, reference: 'VIS-1' } })).toBe('await_visit_review');
    expect(key({ ...afterVisit, lastVisit: { id: 3, review_status: 'approved', submitted_at: null, reference: 'VIS-1' } })).toBe('await_crd');
    expect(key({ ...afterVisit, crd: { id: 1, status: 'feasibility_review', version: 1 } })).toBe('await_crd_review');
    expect(key({ ...afterVisit, crd: { id: 1, status: 'customer_review', version: 1 } })).toBe('crd_customer_review');
    const crdOk = { ...afterVisit, crd: { id: 1, status: 'approved', version: 1 } };
    expect(key(crdOk)).toBe('prepare_quotation');
    expect(key({ ...crdOk, quote: { id: 2, number: 'Q-1', status: 'pending_approval', sent_at: null } })).toBe('await_quote_approval');
    expect(key({ ...crdOk, quote: { id: 2, number: 'Q-1', status: 'approved', sent_at: null } })).toBe('share_quotation');
    expect(key({ ...crdOk, quote: { id: 2, number: 'Q-1', status: 'sent', sent_at: '2026-12-10T00:00:00Z' } })).toBe('quote_followup');
    expect(key({ ...crdOk, quote: { id: 2, number: 'Q-1', status: 'negotiation', sent_at: null } })).toBe('quote_revision');
    const accepted = { ...crdOk, quote: { id: 2, number: 'Q-1', status: 'accepted', sent_at: null } };
    expect(key(accepted)).toBe('prepare_agreement');
    expect(key({ ...accepted, agreement: { id: 4, status: 'pending_approval' } })).toBe('await_agreement');
    const signed = { ...accepted, agreement: { id: 4, status: 'accepted' } };
    expect(key(signed)).toBe('handover');
    expect(key({ ...signed, project: { id: 5, code: 'PRJ-1', stage: 'development' }, invoices: { issued: 1, outstanding: true, paid: false } })).toBe('payment_followup');
    expect(key({ ...signed, project: { id: 5, code: 'PRJ-1', stage: 'development' } })).toBe('project_progress');
    expect(key({ ...signed, project: { id: 5, code: 'PRJ-1', stage: 'delivered' } })).toBe('after_sales');
    expect(key({ ...signed, project: { id: 5, code: 'PRJ-1', stage: 'delivered' }, feedback: 1 })).toBe('relationship');
  });

  it('puts urgent work first: corrections, then overdue follow-ups, then a visit in progress', () => {
    const draft = { id: 3, percent: 60, review_status: 'correction_requested' };
    const late = [{ id: 9, due_date: '2026-12-10', note: 'Price question' }];
    expect(key({ contacted: true, myDraft: draft, followups: late })).toBe('fix_visit');
    expect(key({ followups: late, crd: { id: 1, status: 'internal_review', version: 1 }, ...afterVisit })).toBe('followup_overdue');
    expect(key({ contacted: true, myDraft: { ...draft, review_status: 'not_submitted' }, followups: [{ id: 9, due_date: '2026-12-18', note: null }] })).toBe('continue_visit');
    const a = nextAction(base({ contacted: true, followups: late }), SALES);
    expect(a.priority).toBe('urgent');
    expect(a.target).toEqual({ kind: 'followup', id: 9 });
    expect(a.how[0]).toContain('Price question');
  });

  it('gives an action to the team instead when the role lacks the permission', () => {
    const crdOk = { ...afterVisit, crd: { id: 1, status: 'approved', version: 1 } };
    expect(nextAction(base(crdOk), PRESALES).key).toBe('await_quotation');
    expect(nextAction(base(crdOk), PRESALES).owner).toBe('team');
    const approved = { ...afterVisit, lastVisit: { id: 3, review_status: 'approved', submitted_at: null, reference: 'VIS-1' } };
    expect(nextAction(base(approved), PRESALES).key).toBe('prepare_crd');
    expect(nextAction(base(approved), SALES).key).toBe('await_crd');
  });

  it('explains every block in both languages, and never blocks the salesperson’s own work', () => {
    const waits: Partial<Snapshot>[] = [
      { ...afterVisit, lastVisit: { id: 3, review_status: 'pending', submitted_at: null, reference: 'VIS-1' } },
      { ...afterVisit, crd: { id: 1, status: 'internal_review', version: 1 } },
      { ...afterVisit, crd: { id: 1, status: 'approved', version: 1 }, quote: { id: 2, number: 'Q-1', status: 'pending_approval', sent_at: null } },
    ];
    for (const w of waits) {
      const a = nextAction(base(w), SALES);
      expect(a.owner, a.key).not.toBe('me');
      expect(a.blocked?.[0].length, a.key).toBeGreaterThan(20);
      expect(a.blocked?.[1].length, a.key).toBeGreaterThan(10);
    }
    expect(nextAction(base(waits[1]), SALES).blocked![0]).toContain('Quotation cannot be prepared yet'.slice(1));
    for (const s of [{}, { contacted: true }]) expect(nextAction(base(s), SALES).blocked).toBeNull();
  });

  it('fills in names and quotation numbers, in both languages', () => {
    const a = nextAction(base({ ...afterVisit, crd: { id: 1, status: 'approved', version: 1 }, quote: { id: 2, number: 'Q-2026-007', status: 'approved', sent_at: null } }), SALES);
    expect(a.title[0]).toBe('Share quotation Q-2026-007 with Cafe X');
    expect(a.title[1]).toContain('Q-2026-007');
    expect(a.target).toEqual({ kind: 'admin', path: '/quotations/2' });
  });

  it('closes a lost lead without pretending work is due', () => {
    const a = nextAction(base({ customer: { ...base().customer, status: 'lost' } }), SALES);
    expect(a.key).toBe('lost');
    expect(a.priority).toBe('low');
    expect(journey(base({ customer: { ...base().customer, status: 'lost' } }), a).stages.filter((s) => s.state === 'closed').length).toBeGreaterThan(5);
  });
});

describe('journey', () => {
  it('marks completed, current and waiting stages from records only', () => {
    const s = base({ ...afterVisit, crd: { id: 1, status: 'internal_review', version: 1 } });
    const j = journey(s, nextAction(s, SALES));
    const st = Object.fromEntries(j.stages.map((x) => [x.key, x.state]));
    expect(st).toMatchObject({ lead: 'done', contact: 'done', visit: 'done', requirements: 'done', proposal: 'waiting_admin', quotation: 'pending' });
    expect(j.current).toBe('proposal');
    expect(j.percent).toBe(Math.round((4 / STAGE_KEYS.length) * 100));
  });
  it('a brand-new lead is at Contact with only the Lead stage done', () => {
    const s = base();
    const j = journey(s, nextAction(s, SALES));
    expect(j.current).toBe('contact');
    expect(j.stages.filter((x) => x.done).map((x) => x.key)).toEqual(['lead']);
  });
  it('sorts my urgent work before waiting items', () => {
    const mine = nextAction(base({ contacted: true, followups: [{ id: 1, due_date: '2026-12-01', note: null }] }), SALES);
    const wait = nextAction(base({ ...afterVisit, crd: { id: 1, status: 'internal_review', version: 1 } }), SALES);
    const normal = nextAction(base({ contacted: true }), SALES);
    expect([wait, normal, mine].sort(compareActions).map((a) => a.key)).toEqual(['followup_overdue', 'start_visit', 'await_crd_review']);
    expect(TASK_CATEGORIES).toContain(mine.category);
  });
});

describe('playbook and discovery templates', () => {
  it('has guidance in both languages for every stage and every help article', () => {
    for (const k of STAGE_KEYS) for (const part of ['what', 'why', 'say', 'collect', 'how', 'approval'] as const) {
      expect(STAGE_GUIDE[k][part][0].length, `${k}.${part}`).toBeGreaterThan(5);
      expect(STAGE_GUIDE[k][part][1].length, `${k}.${part} bn`).toBeGreaterThan(5);
    }
    expect(HELP.length).toBeGreaterThanOrEqual(12);
    for (const a of HELP) { expect(a.title[1].length).toBeGreaterThan(3); expect(a.steps.length).toBeGreaterThan(1); }
  });
  it('uses unique discovery keys and does not show restaurant questions to other businesses', () => {
    const keys = Object.values(DISCOVERY).flatMap((d) => d.groups.flatMap((g) => g.fields.map((f) => f.key)));
    expect(new Set(keys).size).toBe(keys.length);
    expect(discoveryFields('retail').some((f) => f.key.startsWith('r_'))).toBe(false);
    expect(discoveryFields(undefined).every((f) => f.key.startsWith('r_'))).toBe(true);
  });
  it('requires the category’s own questions, and not restaurant service types, for a retail shop', () => {
    const d: PortalData = { profile: { business_kind: 'retail', category: 'Grocery', outlets: 1, difficulties: 'Stock runs out' }, portal: { discovery: {} } };
    const missing = stepProblems('business', d).map((p) => p.field);
    expect(missing).toEqual(expect.arrayContaining(['rt_billing', 'rt_barcode', 'rt_stock', 'rt_problem']));
    expect(missing).not.toContain('dine_in');
    d.portal!.discovery = { rt_billing: 'manual', rt_barcode: 'no', rt_stock: 'yes', rt_problem: 'Stock runs out' };
    expect(stepProblems('business', d)).toEqual([]);
    expect(stepProblems('modules', d)).toEqual([]); // restaurant modules are optional for retail
  });
  it('keeps the original restaurant rules when no category is recorded', () => {
    const v: any = portalVisit();
    expect(stepProblems('business', v)).toEqual([]);
    expect(visitProblems(v)).toEqual([]);
    const missingDineIn = { ...v, profile: { ...v.profile, dine_in: '' } };
    expect(stepProblems('business', missingDineIn).map((p) => p.field)).toContain('dine_in');
    expect(stepProblems('modules', { ...v, modules: {} }).map((p) => p.field)).toContain('modules');
  });
});

describe('follow-ups do not skip stages', () => {
  it('places an overdue follow-up at the first unfinished stage', () => {
    const s = base({ ...afterVisit, crd: { id: 1, status: 'internal_review', version: 1 }, followups: [{ id: 1, due_date: '2026-12-01', note: null }] });
    const a = nextAction(s, SALES);
    expect(a.key).toBe('followup_overdue');
    expect(journey(s, a).current).toBe('proposal');
  });
});
