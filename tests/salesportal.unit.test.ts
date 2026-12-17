/** Pure checks of the shared step rules. No database needed: `npx vitest run tests/salesportal.unit.test.ts` */
import { describe, expect, it } from 'vitest';
import { DATA_STEPS, GUIDES, STEP_KEYS, STEP_PARTS, progress, stepProblems, type PortalData } from '../shared/salesportal';
import { visitProblems } from '../shared/core';
import { portalVisit, portalCustomer } from './fixtures';

describe('Salesman Portal step rules', () => {
  it('has ten steps, guidance in both languages for every step, and a data owner for every data step', () => {
    expect(STEP_KEYS).toHaveLength(10);
    for (const k of STEP_KEYS) for (const part of ['title', 'what', 'why', 'ask', 'enter', 'check'] as const) {
      expect(GUIDES[k][part][0].length, `${k}.${part} en`).toBeGreaterThan(3);
      expect(GUIDES[k][part][1].length, `${k}.${part} bn`).toBeGreaterThan(3);
    }
    expect(Object.keys(STEP_PARTS).sort()).toEqual([...DATA_STEPS].sort());
  });

  it('calculates progress only from stored step states', () => {
    expect(progress({})).toEqual({ done: 0, total: 10, percent: 0 });
    expect(progress({ intro: { status: 'completed' }, business: { status: 'completed' }, problems: { status: 'in_progress' } }).percent).toBe(20);
    expect(progress({ intro: { status: 'needs_attention' } }).percent).toBe(0);
    expect(progress(Object.fromEntries(STEP_KEYS.map((k) => [k, { status: 'completed' }])) as any).percent).toBe(100);
  });

  it('accepts a complete visit on every step', () => {
    const d = portalVisit();
    for (const k of STEP_KEYS) expect(stepProblems(k, d, portalCustomer), k).toEqual([]);
    expect(visitProblems(d)).toEqual([]); // the portal's steps cover everything the admin form requires
  });

  it('names what is missing on each step', () => {
    const empty: PortalData = {};
    const fields = (k: Parameters<typeof stepProblems>[0], d: PortalData = empty, c: any = {}) => stepProblems(k, d, c).map((p) => p.field);
    expect(fields('intro')).toEqual(expect.arrayContaining(['restaurant_name', 'phone', 'city', 'visit_at', 'visit_type', 'purpose', 'introduced', 'contacts']));
    expect(fields('business')).toEqual(expect.arrayContaining(['category', 'outlets', 'dine_in', 'difficulties']));
    expect(fields('problems')).toEqual(['problems']);
    expect(fields('problems', { portal: { problems: { other: 'yes' } } })).toEqual(['other_text']);
    expect(fields('tech')).toEqual(expect.arrayContaining(['has_desktop', 'internet_stable']));
    expect(fields('modules')).toEqual(['modules']);
    expect(fields('modules', { modules: { pos: { need: 'required' } } })).toEqual(['priority']);
    expect(fields('printers', { printing: { printer_count: 2 }, printers: [{ purpose: 'kitchen', model: 'x', connection: 'usb', paper: '80' }] })).toEqual(['printers']);
    expect(fields('android', { android: { wants_android_print: 'yes' } })).toEqual(['admin_device']);
    expect(fields('android', { android: { wants_android_print: 'no' } })).toEqual([]);
    expect(fields('custom')).toEqual(['custom']);
    expect(fields('custom', { portal: { custom_extra: { none: 'yes' } } })).toEqual([]);
    expect(fields('confirm', { info: { result: 'followup', notes: 'x' } })).toEqual(expect.arrayContaining(['next_followup', 'reviewed', 'next_action']));
  });

  it('rejects bad values, not only empty ones', () => {
    const d = portalVisit();
    expect(stepProblems('intro', d, { ...portalCustomer, phone: 'abc' }).map((p) => [p.field, p.problem])).toEqual([['phone', 'invalid']]);
    expect(stepProblems('tech', { ...d, tech: { ...d.tech, has_desktop: 'maybe' } }).map((p) => p.field)).toEqual(['has_desktop']);
  });
});
