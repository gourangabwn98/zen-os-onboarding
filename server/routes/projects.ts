/** Handover, project stages, tasks, QA, acceptance, defects, change requests and delivery. */
import { Router } from 'express';
import { attach, count, find, insert, json, one, tx, update } from '../db';
import { activeUser, activity, addToTeam, attachmentFor, audit, bad, can, conflict, customerFor, forbidden, h, idOf, need, notFound, nextNumber, notify, num, optText, pick, text, today, visibleFilter, type User } from '../lib';
import { CONFIRM_METHOD, PRIORITY, PROJECT_STAGES, TASK_STATUS, TEST_RESULT, isDate, labelOf } from '../../shared/core';
import { deliveryChecklist, handoverChecklist, releaseBlockers, scopeRequirements, testBlockers } from '../rules';
import { requestApproval } from '../approvals';
import { emit } from '../comms';

export const projects = Router();
const touch = (req: any) => ({ updated_at: new Date(), updated_by: req.user.id });
const optDate = (v: unknown) => { if (v === undefined) return undefined; if (v === null || v === '') return null; if (!isDate(String(v))) throw bad('Date is not valid.', 'তারিখ সঠিক নয়।'); return String(v); };

/** Developers and QA only reach projects of customers they are on the team of. */
export async function projectFor(user: User, id: unknown, lock = false) {
  const p = await one('projects', { id: idOf(id) });
  if (!p) throw notFound();
  await customerFor(user, p.customer_id);
  return p;
}
function inStage(p: any, ...stages: string[]) {
  if (!stages.includes(p.stage)) throw conflict(`Not allowed while the project is in “${labelOf(PROJECT_STAGES, p.stage)[0]}”.`, `Project “${labelOf(PROJECT_STAGES, p.stage)[1]}” ধাপে থাকলে এটি করা যাবে না।`);
}
/** Percent of a project's tasks that are done (0 when it has no tasks). */
export async function taskProgress(projectIds: number[]) {
  const tally = new Map<number, { all: number; done: number }>();
  for (const t of await find('tasks', { project_id: { $in: projectIds } }, { projection: { project_id: 1, status: 1 } })) {
    const x = tally.get(t.project_id) ?? { all: 0, done: 0 };
    x.all++; if (t.status === 'done') x.done++;
    tally.set(t.project_id, x);
  }
  return (id: number) => { const x = tally.get(id); return x?.all ? Math.round((100 * x.done) / x.all) : 0; };
}

projects.get('/projects', h(async (req) => {
  let rows = await find('projects', await visibleFilter(req.user), { sort: { id: -1 }, limit: 200, projection: { id: 1, code: 1, name: 1, stage: 1, target_date: 1, customer_id: 1, pm_id: 1 } });
  const pct = await taskProgress(rows.map((r) => r.id));
  rows = await attach(rows, 'customers', 'customer_id', 'restaurant_name', 'restaurant_name');
  rows = await attach(rows, 'users', 'pm_id', 'name', 'pm_name');
  return rows.map(({ customer_id, pm_id, ...r }) => ({ ...r, progress: pct(r.id) }));
}));

projects.post('/agreements/:id/project', need('handover.manage'), h(async (req) => tx(async () => {
  const a = await one('agreements', { id: idOf(req.params.id) });
  if (!a) throw notFound();
  const c = await customerFor(req.user, a.customer_id);
  if (a.status !== 'accepted') throw bad('The agreement is not approved yet.', 'Agreement এখনো অনুমোদিত নয়।');
  if (await one('projects', { agreement_id: a.id })) throw conflict('A project already exists for this agreement.', 'এই agreement-এর project আগেই আছে।');
  const crd = await one('crds', { customer_id: c.id, cycle: a.cycle, status: 'approved' });
  if (!crd) throw bad('There is no approved CRD.', 'অনুমোদিত CRD নেই।');
  const quote = await one('quotations', { id: a.quotation_id });
  const p = await insert('projects', { code: await nextNumber('PRJ'), name: optText(req.body.name, 200) ?? `Zen OS — ${c.restaurant_name}`, customer_id: c.id, cycle: a.cycle, quotation_id: a.quotation_id, agreement_id: a.id, crd_id: crd.id, target_date: quote?.delivery_date, created_by: req.user.id, updated_by: req.user.id });
  await activity(c.id, 'project', `Project ${p.code} created; handover in preparation`, req.user.id);
  await audit(req, 'project.create', 'project', p.id);
  return { id: p.id };
})));

projects.get('/projects/:id', h(async (req) => {
  const p = await projectFor(req.user, req.params.id);
  const by = (table: string, sort: any = { id: -1 }, limit?: number) => find(table, { project_id: p.id }, { sort, limit });
  const customer = await one('customers', { id: p.customer_id }, { projection: { id: 1, restaurant_name: 1, android_requested: 1, android_status: 1 } });
  const reqCode = async (rows: any[]) => attach(rows, 'requirements', 'requirement_id', 'code', 'requirement_code');
  const teamIds = (await find('customer_team', { customer_id: p.customer_id })).map((t) => t.user_id);
  const tasks = await attach(await reqCode(await by('tasks', { id: 1 })), 'users', 'assignee_id', 'name', 'assignee_name');
  tasks.sort((a, b) => (a.parent_id ?? a.id) - (b.parent_id ?? b.id) || (a.parent_id ? 1 : 0) - (b.parent_id ? 1 : 0) || a.id - b.id);
  const milestones = (await by('milestones', { id: 1 })).sort((a, b) => (a.due ? 0 : 1) - (b.due ? 0 : 1) || String(a.due ?? '').localeCompare(String(b.due ?? '')) || a.id - b.id);
  return {
    project: { ...p, progress: (await taskProgress([p.id]))(p.id) }, customer,
    requirements: await scopeRequirements(p),
    team: await find('users', { id: { $in: teamIds }, active: true }, { sort: { name: 1 }, projection: { id: 1, name: 1, role: 1 } }),
    handover: await handoverChecklist(p), delivery: await deliveryChecklist(p),
    release_blockers: await releaseBlockers(p),
    milestones,
    tasks,
    comments: await attach(await by('comments', { id: -1 }, 100), 'users', 'user_id', 'name', 'user_name'),
    tests: await attach(await reqCode(await by('test_cases', { id: 1 })), 'users', 'tested_by', 'name', 'tested_by_name'),
    defects: await reqCode(await by('defects')),
    changes: (await by('change_requests')).map((c: any) => (can(req.user, 'quotation.view') ? c : { ...c, cost_impact: null })),
    demos: await by('demos'),
    acceptances: await by('acceptances'),
    approvals: await attach(await find('approvals', { entity_type: 'project', entity_id: p.id }, { sort: { id: -1 } }), 'users', 'decided_by', 'name', 'decided_by_name'),
    attachments: await find('attachments', { customer_id: p.customer_id, ...(can(req.user, 'quotation.view') ? {} : { entity_type: { $nin: ['quotation', 'agreement', 'invoice'] } }) }, { sort: { id: -1 }, limit: 100, projection: { id: 1, filename: 1, size: 1, uploaded_at: 1 } }),
    activity: await attach(await find('audit_logs', { entity_type: 'project', entity_id: p.id }, { sort: { id: -1 }, limit: 50, projection: { action: 1, created_at: 1, user_id: 1 } }), 'users', 'user_id', 'name', 'user_name'),
  };
}));

projects.patch('/projects/:id', need('project.manage', 'handover.manage'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  if (p.stage !== 'not_started' && !can(req.user, 'project.manage')) throw forbidden();
  const b = req.body;
  const person = async (v: unknown, roles: string[]) => (v === undefined ? undefined : v === null || v === '' ? null : (await activeUser(v, roles)).id);
  const patch: any = {
    pm_id: await person(b.pm_id, ['pm', 'super_admin', 'admin']), tl_id: await person(b.tl_id, ['tech_lead', 'super_admin']), developer_id: await person(b.developer_id, ['developer', 'tech_lead']),
    target_date: optDate(b.target_date), notes: b.notes === undefined ? undefined : optText(b.notes), name: b.name === undefined ? undefined : text(b.name, 'Name', 'নাম', 200),
  };
  if (b.checks) {
    const checks = { ...p.handover };
    for (const k of ['customer_verified', 'scope_confirmed', 'exclusions_confirmed', 'payment_confirmed', 'advance_received']) if (k in b.checks) checks[k] = b.checks[k] === true;
    patch.handover = json(checks);
  }
  await update('projects', p.id, { ...patch, ...touch(req) });
  await addToTeam(p.customer_id, patch.pm_id, patch.tl_id, patch.developer_id);
  await audit(req, 'project.update', 'project', p.id, patch);
  return { ok: true };
})));

projects.post('/projects/:id/handover/submit', need('handover.manage'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  inStage(p, 'not_started');
  const missing = (await handoverChecklist(p)).filter((i) => i.mandatory && !i.met);
  if (missing.length) throw bad(`Handover is incomplete: ${missing.map((m) => m.label[0]).join(', ')}`, `Handover অসম্পূর্ণ: ${missing.map((m) => m.label[1]).join(', ')}`, { missing: missing.map((m) => m.key) });
  await requestApproval(req, { type: 'handover', entity_type: 'project', entity_id: p.id, customer_id: p.customer_id, title: `${p.code} ${p.name}`, previous_status: p.stage, new_status: 'planning' });
  return { ok: true };
})));

const FLOW: Record<string, string[]> = { planning: ['development'], development: ['internal_testing'], internal_testing: ['development', 'customer_demo'], customer_demo: ['customer_review'], revision: ['development', 'internal_testing'] };
projects.post('/projects/:id/stage', need('project.manage'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  const to = pick(req.body.to, PROJECT_STAGES, 'stage');
  const reason = optText(req.body.reason, 500);
  let patch: Record<string, unknown> = { stage: to };
  if (to === 'on_hold' || to === 'cancelled') {
    if (['delivered', 'cancelled', 'on_hold'].includes(p.stage) && !(p.stage === 'on_hold' && to === 'cancelled')) inStage(p);
    if (!reason) throw bad('Give a reason.', 'কারণ লিখুন।');
    if (to === 'on_hold') patch.held_from = p.stage;
  } else if (p.stage === 'on_hold') {
    if (to !== p.held_from) throw conflict('A project on hold can only return to its previous stage.', 'স্থগিত project শুধু আগের ধাপে ফিরতে পারে।');
  } else {
    if (!FLOW[p.stage]?.includes(to)) throw conflict(`A project cannot move from “${labelOf(PROJECT_STAGES, p.stage)[0]}” to “${labelOf(PROJECT_STAGES, to)[0]}”.`, `“${labelOf(PROJECT_STAGES, p.stage)[1]}” থেকে “${labelOf(PROJECT_STAGES, to)[1]}” ধাপে যাওয়া যায় না।`);
    if (to === 'customer_demo') {
      const blockers = await testBlockers(p);
      if (blockers.length) throw bad(`QA is not complete. ${blockers.map((b) => b[0]).join('; ')}`, `QA সম্পূর্ণ নয়। ${blockers.map((b) => b[1]).join('; ')}`);
    }
    const enteredDemo = await one('audit_logs', { action: 'project.stage', entity_type: 'project', entity_id: p.id, 'detail.to': 'customer_demo' }, { sort: { id: -1 } });
    if (to === 'customer_review' && !(await one('demos', { project_id: p.id, ...(enteredDemo ? { created_at: { $gte: enteredDemo.created_at } } : {}) }))) throw bad('Record the customer demo first.', 'আগে customer demo লিখুন।');
  }
  await update('projects', p.id, { ...patch, ...touch(req) });
  await activity(p.customer_id, 'project', `${p.code}: ${labelOf(PROJECT_STAGES, to)[0]}${reason ? ` (${reason})` : ''}`, req.user.id);
  await audit(req, 'project.stage', 'project', p.id, { from: p.stage, to, reason });
  if (to === 'customer_demo') await emit('demo_ready', p.customer_id, { project: p.name }, `demo_ready:${p.id}:${Date.now()}`);
  if (to === 'internal_testing') {
    // QA engineers only see customers whose team they are on, so say so when nobody has been added.
    const teamIds = (await find('customer_team', { customer_id: p.customer_id })).map((t) => t.user_id);
    const onTeam = (await find('users', { id: { $in: teamIds }, role: 'qa', active: true }, { projection: { id: 1 } })).map((r) => r.id);
    if (onTeam.length) await notify(onTeam, 'qa_ready', [`${p.code} is ready for QA`, `${p.code} QA-র জন্য তৈরি`], `/projects/${p.id}`);
    else await notify([p.pm_id, p.tl_id], 'qa_unassigned', [`${p.code} is ready for testing but no QA engineer is on its team`, `${p.code} testing-এর জন্য তৈরি, কিন্তু team-এ কোনো QA engineer নেই`], `/projects/${p.id}`);
  }
  return { ok: true };
})));

projects.post('/projects/:id/release', need('project.manage'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  inStage(p, 'approved');
  const blockers = await releaseBlockers(p);
  if (blockers.length) throw bad(blockers.map((b) => b[0]).join('; '), blockers.map((b) => b[1]).join('; '));
  await requestApproval(req, { type: 'release', entity_type: 'project', entity_id: p.id, customer_id: p.customer_id, title: `${p.code} ${p.name}`, previous_status: 'approved', new_status: 'ready_for_deployment' });
  return { ok: true };
})));

/* ---------- tasks, milestones, comments ---------- */
projects.post('/projects/:id/milestones', need('project.manage'), h(async (req) => {
  const p = await projectFor(req.user, req.params.id);
  const m = await insert('milestones', { project_id: p.id, title: text(req.body.title, 'Title', 'শিরোনাম', 200), due: optDate(req.body.due) });
  await audit(req, 'milestone.create', 'project', p.id, { milestone: m.id });
  return { id: m.id };
}));
projects.patch('/milestones/:id', need('project.manage'), h(async (req) => {
  const m = await one('milestones', { id: idOf(req.params.id) });
  if (!m) throw notFound();
  await projectFor(req.user, m.project_id);
  await update('milestones', m.id, { done: req.body.done === true });
  if (req.body.done === true && !m.done) { const pr = await one('projects', { id: m.project_id }); await emit('milestone_completed', pr.customer_id, { project: pr.name, detail: m.title }, `milestone_completed:${m.id}`); }
  await audit(req, 'milestone.update', 'project', m.project_id, { milestone: m.id, done: req.body.done === true });
  return { ok: true };
}));

async function sameProject(table: string, id: unknown, projectId: number) {
  if (id === undefined || id === null || id === '') return null;
  const r = await one(table, { id: idOf(id), project_id: projectId });
  if (!r) throw bad('The linked item is not part of this project.', 'যুক্ত করা item এই project-এর নয়।');
  return r.id;
}
projects.post('/projects/:id/tasks', need('project.manage'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  if (p.stage === 'cancelled') inStage(p);
  const b = req.body;
  const assignee = b.assignee_id ? (await activeUser(b.assignee_id)).id : null;
  let requirement = null;
  if (b.requirement_id) {
    requirement = (await scopeRequirements(p)).find((r) => r.id === Number(b.requirement_id))?.id;
    if (!requirement) throw bad('That requirement is not in the approved scope.', 'ওই চাহিদা অনুমোদিত পরিধিতে নেই।');
  }
  const t = await insert('tasks', { project_id: p.id, title: text(b.title, 'Title', 'শিরোনাম', 300), assignee_id: assignee, requirement_id: requirement, parent_id: await sameProject('tasks', b.parent_id, p.id), depends_on: await sameProject('tasks', b.depends_on, p.id), due: optDate(b.due), priority: b.priority ? pick(b.priority, PRIORITY, 'priority') : 'medium', created_by: req.user.id, updated_by: req.user.id });
  if (assignee) { await addToTeam(p.customer_id, assignee); await notify([assignee], 'task_assigned', [`Task assigned: ${t.title}`, `Task পেলেন: ${t.title}`], `/projects/${p.id}`); }
  await audit(req, 'task.create', 'project', p.id, { task: t.id });
  return { id: t.id };
})));

projects.patch('/tasks/:id', need('task.update', 'project.manage'), h(async (req) => tx(async () => {
  const t = await one('tasks', { id: idOf(req.params.id) });
  if (!t) throw notFound();
  const p = await projectFor(req.user, t.project_id);
  const manager = can(req.user, 'project.manage');
  if (!manager && t.assignee_id !== req.user.id) throw forbidden();
  const b = req.body;
  const patch: any = {};
  if (b.status !== undefined) {
    patch.status = pick(b.status, TASK_STATUS, 'status');
    if (['in_progress', 'done'].includes(patch.status) && ['not_started', 'on_hold', 'cancelled'].includes(p.stage)) throw bad('Work cannot start until the handover is approved.', 'Handover অনুমোদন না হওয়া পর্যন্ত কাজ শুরু করা যায় না।');
    if (patch.status === 'blocked') patch.blocked_reason = text(b.blocked_reason, 'What is blocking', 'কী আটকে রেখেছে', 500);
    if (patch.status === 'done') {
      if (t.depends_on && !(await one('tasks', { id: t.depends_on, status: 'done' }))) throw bad('Finish the task this one depends on first.', 'আগে যে task-এর ওপর নির্ভরশীল সেটি শেষ করুন।');
      if (await one('tasks', { parent_id: t.id, status: { $ne: 'done' } })) throw bad('Finish the subtasks first.', 'আগে subtask শেষ করুন।');
    }
    patch.completed_at = patch.status === 'done' ? new Date() : null;
  }
  if (manager) {
    if (b.assignee_id !== undefined) { patch.assignee_id = b.assignee_id ? (await activeUser(b.assignee_id)).id : null; await addToTeam(p.customer_id, patch.assignee_id); }
    if (b.due !== undefined) patch.due = optDate(b.due);
    if (b.priority !== undefined) patch.priority = pick(b.priority, PRIORITY, 'priority');
  }
  await update('tasks', t.id, { ...patch, ...touch(req) });
  await audit(req, 'task.update', 'project', p.id, { task: t.id, ...patch });
  return { ok: true };
})));

projects.post('/projects/:id/comments', h(async (req) => {
  const p = await projectFor(req.user, req.params.id);
  await insert('comments', { project_id: p.id, task_id: await sameProject('tasks', req.body.task_id, p.id), user_id: req.user.id, body: text(req.body.body, 'Comment', 'মন্তব্য', 2000) });
  return { ok: true };
}));

/* ---------- QA ---------- */
projects.post('/projects/:id/tests', need('qa.manage'), h(async (req) => {
  const p = await projectFor(req.user, req.params.id);
  const r = (await scopeRequirements(p)).find((x) => x.id === Number(req.body.requirement_id));
  if (!r) throw bad('Link the test to a requirement in the approved CRD.', 'Test-টি অনুমোদিত CRD-র কোনো চাহিদার সঙ্গে যুক্ত করুন।');
  const t = await insert('test_cases', { project_id: p.id, requirement_id: r.id, scenario: text(req.body.scenario, 'Scenario', 'Test scenario'), expected: text(req.body.expected, 'Expected result', 'প্রত্যাশিত ফলাফল'), severity: pick(req.body.severity ?? 'medium', PRIORITY, 'severity'), created_by: req.user.id });
  await audit(req, 'test.create', 'project', p.id, { test: t.id });
  return { id: t.id };
}));

projects.post('/tests/:id/result', need('qa.manage'), h(async (req) => tx(async () => {
  const t = await one('test_cases', { id: idOf(req.params.id) });
  if (!t) throw notFound();
  const p = await projectFor(req.user, t.project_id);
  if (['not_started', 'on_hold', 'cancelled'].includes(p.stage)) inStage(p);
  const result = pick(req.body.result, TEST_RESULT, 'result');
  const actual = optText(req.body.actual);
  if (['fail', 'blocked'].includes(result) && !actual) throw bad('Write what actually happened.', 'আসলে কী হয়েছে লিখুন।');
  const severity = req.body.severity ? pick(req.body.severity, PRIORITY, 'severity') : t.severity;
  await attachmentFor(p.customer_id, req.body.attachment_id, false);
  await update('test_cases', t.id, { result, actual, severity, tested_by: req.user.id, tested_at: new Date() });
  const defect = await one('defects', { test_case_id: t.id });
  if (result === 'fail') {
    if (defect) await update('defects', defect.id, { status: 'open', severity, description: actual, ...touch(req) });
    else await insert('defects', { project_id: p.id, requirement_id: t.requirement_id, test_case_id: t.id, title: t.scenario.slice(0, 200), description: actual, severity, source: 'qa', created_by: req.user.id, updated_by: req.user.id });
    await notify([p.developer_id, p.tl_id, p.pm_id], 'qa_failure', [`QA failed in ${p.code}: ${t.scenario.slice(0, 80)}`, `${p.code}-এ QA ব্যর্থ: ${t.scenario.slice(0, 80)}`], `/projects/${p.id}`);
  }
  if (result === 'pass' && defect) await update('defects', defect.id, { status: 'verified', ...touch(req) });
  await audit(req, 'test.result', 'project', p.id, { test: t.id, result, severity });
  return { ok: true };
})));

projects.patch('/defects/:id', need('task.update', 'project.manage', 'qa.manage'), h(async (req) => tx(async () => {
  const d = await one('defects', { id: idOf(req.params.id) });
  if (!d) throw notFound();
  await projectFor(req.user, d.project_id);
  const status = req.body.status;
  if (!['open', 'fixed', 'verified'].includes(status)) throw bad('Choose a valid status.', 'সঠিক status বেছে নিন।');
  if (status !== 'fixed' && !can(req.user, 'qa.manage')) throw forbidden(); // only QA verifies or reopens
  if (status === 'verified' && d.test_case_id && !(await one('test_cases', { id: d.test_case_id, result: 'pass' }))) throw bad('Retest and pass the linked test case first.', 'আগে যুক্ত test case আবার চালিয়ে pass করান।');
  await update('defects', d.id, { status, ...touch(req) });
  await audit(req, 'defect.status', 'project', d.project_id, { defect: d.id, from: d.status, to: status });
  return { ok: true };
})));

/* ---------- demo and acceptance ---------- */
projects.post('/projects/:id/demos', need('acceptance.record'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  inStage(p, 'customer_demo', 'customer_review');
  const held_on = String(req.body.held_on ?? '');
  if (!isDate(held_on) || held_on > today()) throw bad('Give the date of the demo.', 'Demo-র তারিখ দিন।');
  await insert('demos', { project_id: p.id, held_on, attendees: text(req.body.attendees, 'Attendees', 'কে কে ছিলেন', 500), feedback: text(req.body.feedback, 'Feedback', 'মতামত'), recorded_by: req.user.id });
  await audit(req, 'demo.record', 'project', p.id);
  return { ok: true };
})));

async function recordAcceptance(req: any, p: any, stage: 'result' | 'delivery') {
  const accepted = req.body.accepted === true;
  const note = accepted ? optText(req.body.note, 2000) : text(req.body.note, 'What was not accepted', 'কী গ্রহণ করেননি', 2000);
  await insert('acceptances', { project_id: p.id, stage, accepted, confirmed_by: text(req.body.confirmed_by, 'Customer’s name', 'গ্রাহকের নাম', 200), method: pick(req.body.method, CONFIRM_METHOD, 'method'), attachment_id: await attachmentFor(p.customer_id, req.body.attachment_id, accepted), note, recorded_by: req.user.id });
  await activity(p.customer_id, 'acceptance', `${p.code}: customer ${accepted ? 'accepted' : 'did not accept'} the ${stage}`, req.user.id);
  await audit(req, `acceptance.${stage}`, 'project', p.id, { accepted });
  return accepted;
}
projects.post('/projects/:id/acceptance', need('acceptance.record'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  inStage(p, 'customer_review');
  const accepted = await recordAcceptance(req, p, 'result');
  if (accepted) {
    const blockers = await testBlockers(p);
    if (blockers.length) throw bad(blockers.map((b) => b[0]).join('; '), blockers.map((b) => b[1]).join('; '));
  }
  await update('projects', p.id, { stage: accepted ? 'approved' : 'revision', ...touch(req) });
  return { ok: true, stage: accepted ? 'approved' : 'revision' };
})));

/* ---------- defect or change request ---------- */
projects.post('/projects/:id/issues', need('change.manage', 'project.manage', 'acceptance.record'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  if (['not_started', 'cancelled'].includes(p.stage)) inStage(p);
  const title = text(req.body.title, 'Title', 'শিরোনাম', 200);
  const description = text(req.body.description, 'Description', 'বিবরণ');
  if (req.body.kind === 'defect') {
    const r = (await scopeRequirements(p)).find((x) => x.id === Number(req.body.requirement_id));
    if (!r) throw bad('A defect must point to a requirement in the approved CRD. If it is something new, raise a change request.', 'Defect অবশ্যই অনুমোদিত CRD-র কোনো চাহিদার হতে হবে। নতুন কিছু হলে change request করুন।');
    const d = await insert('defects', { project_id: p.id, requirement_id: r.id, title, description, severity: pick(req.body.severity, PRIORITY, 'severity'), source: 'customer', created_by: req.user.id, updated_by: req.user.id });
    await audit(req, 'defect.create', 'project', p.id, { defect: d.id, chargeable: false });
    await notify([p.developer_id, p.pm_id, p.tl_id], 'defect', [`Customer defect in ${p.code}: ${title}`, `${p.code}-এ গ্রাহকের defect: ${title}`], `/projects/${p.id}`);
    return { kind: 'defect', id: d.id };
  }
  if (req.body.kind !== 'change') throw bad('Choose defect or change request.', 'Defect না change request বেছে নিন।');
  const cr = await insert('change_requests', { number: await nextNumber('CR'), project_id: p.id, customer_id: p.customer_id, title, description, history: json([{ at: new Date(), by: req.user.name, to: 'raised' }]), created_by: req.user.id, updated_by: req.user.id });
  await activity(p.customer_id, 'change', `${cr.number} raised: ${title}`, req.user.id);
  await emit('change_submitted', p.customer_id, { reference: cr.number, detail: title, project: p.name }, `change_submitted:${cr.id}`);
  await audit(req, 'change.create', 'project', p.id, { change: cr.id });
  await notify([p.pm_id, p.tl_id], 'change_request', [`Change request ${cr.number}: ${title}`, `Change request ${cr.number}: ${title}`], `/projects/${p.id}`);
  return { kind: 'change', id: cr.id };
})));

/** Each step of the change workflow, with who may take it. */
const CR_NEXT: Record<string, [string, string[]]> = {
  raised: ['scope_review', ['project.manage']], scope_review: ['feasibility', ['requirements.assess']], feasibility: ['estimated', ['project.manage']],
  estimated: ['pending_approval', ['change.manage']], customer_review: ['customer_approved', ['acceptance.record', 'change.manage']],
  customer_approved: ['in_development', ['project.manage']], in_development: ['qa_verified', ['qa.manage']], qa_verified: ['accepted', ['acceptance.record', 'change.manage']],
};
projects.post('/changes/:id/advance', h(async (req) => tx(async () => {
  const cr = await one('change_requests', { id: idOf(req.params.id) });
  if (!cr) throw notFound();
  const p = await projectFor(req.user, cr.project_id, true);
  const b = req.body;
  const push = async (to: string, extra: Record<string, unknown> = {}, note?: string | null) => {
    await update('change_requests', cr.id, { status: to, ...extra, history: json([...cr.history, { at: new Date(), by: req.user.name, to, note }]), ...touch(req) });
    await audit(req, 'change.advance', 'project', p.id, { change: cr.id, from: cr.status, to, note });
    return { ok: true, status: to };
  };
  if (b.reject === true) {
    if (!['raised', 'scope_review', 'feasibility', 'estimated', 'customer_review'].includes(cr.status)) throw conflict('This change can no longer be rejected here.', 'এই change এখানে আর বাতিল করা যায় না।');
    if (!can(req.user, 'change.manage') && !can(req.user, 'project.manage')) throw forbidden();
    return push('rejected', {}, text(b.note, 'Reason', 'কারণ', 1000));
  }
  const step = CR_NEXT[cr.status];
  if (!step) throw conflict('There is no next step to take here.', 'এখানে পরের কোনো ধাপ নেই।');
  const [to, perms] = step;
  if (!perms.some((x) => can(req.user, x))) throw forbidden();
  const confirm = async () => {
    const confirmed_by = text(b.confirmed_by, 'Customer’s name', 'গ্রাহকের নাম', 200);
    const method = pick(b.method, CONFIRM_METHOD, 'method');
    const attachment = await attachmentFor(p.customer_id, b.attachment_id, true);
    return `${confirmed_by} · ${method} · file #${attachment}`;
  };
  switch (cr.status) {
    case 'raised': return push(to, { scope_note: text(b.note, 'Scope review', 'পরিধি যাচাই') }, b.note);
    case 'scope_review': return push(to, { feasibility_note: text(b.note, 'Feasibility', 'Feasibility') }, b.note);
    case 'feasibility': return push(to, { cost_impact: num(b.cost_impact, 'Cost impact'), days_impact: Math.round(num(b.days_impact, 'Days', { max: 1000 })) }, optText(b.note));
    case 'estimated': {
      if (Number(cr.cost_impact) === 0 && Number(cr.days_impact) === 0) return push('customer_review', {}, 'No cost or time impact; management approval not required');
      await push(to);
      await requestApproval(req, { type: 'change_request', entity_type: 'change', entity_id: cr.id, customer_id: p.customer_id, title: `${cr.number} ${cr.title} (cost ${cr.cost_impact}, ${cr.days_impact} days)`, previous_status: 'estimated', new_status: 'customer_review' });
      return { ok: true, status: to };
    }
    case 'customer_review': {
      const proof = await confirm();
      const n = (await count('requirements', { customer_id: p.customer_id })) + 1;
      const r = await insert('requirements', { customer_id: p.customer_id, cycle: p.cycle, code: `REQ-${p.customer_id}-${String(n).padStart(2, '0')}`, kind: 'change', title: cr.title, description: cr.description, acceptance: optText(b.acceptance) ?? cr.description, priority: 'medium', feasibility: 'custom', approval_status: 'approved', created_by: req.user.id, updated_by: req.user.id });
      // The approved scope gets a new version; earlier versions stay readable.
      const old = await one('crds', { id: p.crd_id });
      const version = ((await one('crds', { customer_id: p.customer_id }, { sort: { version: -1 } }))?.version ?? 0) + 1;
      const content = { ...old!.content, functional: [...old!.content.functional, { code: r.code, title: r.title, description: r.description, acceptance: r.acceptance, priority: 'Medium', feasibility: 'Custom work' }], acceptance: [...old!.content.acceptance, `${r.code}: ${r.acceptance}`] };
      await update('crds', old!.id, { status: 'superseded' });
      const next = await insert('crds', { customer_id: p.customer_id, cycle: p.cycle, version, status: 'approved', content: json(content), note: `Added by ${cr.number}`, confirmation: json({ approved: true, proof, change_request: cr.number }), approved_at: new Date(), created_by: req.user.id, updated_by: req.user.id });
      const target = p.target_date ? new Date(Date.parse(p.target_date + 'T00:00:00Z') + cr.days_impact * 86400000).toISOString().slice(0, 10) : null;
      await update('projects', p.id, { crd_id: next.id, target_date: target, ...touch(req) });
      return push(to, { requirement_id: r.id }, proof);
    }
    case 'customer_approved': {
      const dev = await activeUser(b.developer_id, ['developer', 'tech_lead']);
      await insert('tasks', { project_id: p.id, requirement_id: cr.requirement_id, title: `${cr.number}: ${cr.title}`, assignee_id: dev.id, created_by: req.user.id, updated_by: req.user.id });
      await addToTeam(p.customer_id, dev.id);
      // New work reopens the project; acceptance and delivery must happen again.
      if (['customer_demo', 'customer_review', 'approved', 'ready_for_deployment', 'delivered'].includes(p.stage)) await update('projects', p.id, { stage: 'revision', delivery: json({}), ...touch(req) });
      await notify([dev.id], 'task_assigned', [`${cr.number} assigned to you`, `${cr.number} আপনাকে দেওয়া হয়েছে`], `/projects/${p.id}`);
      return push(to, { developer_id: dev.id });
    }
    case 'in_development': {
      const tests = await find('test_cases', { project_id: p.id, requirement_id: cr.requirement_id }, { projection: { result: 1 } });
      if (!tests.length || tests.some((t) => t.result !== 'pass')) throw bad('Add test cases for this change and pass all of them first.', 'আগে এই change-এর test case যোগ করে সব pass করান।');
      return push(to);
    }
    default: return push(to, {}, await confirm());
  }
})));

/* ---------- delivery and training ---------- */
projects.patch('/projects/:id/delivery', need('delivery.manage'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  inStage(p, 'ready_for_deployment');
  const d = { ...p.delivery };
  const b = req.body;
  for (const k of ['production_config', 'customer_account', 'staff_accounts', 'training_customer', 'training_admin', 'training_waiter', 'training_kitchen', 'printer_setup', 'documentation', 'support_shared']) if (k in b) d[k] = b[k] === true;
  if ('delivery_date' in b) d.delivery_date = optDate(b.delivery_date);
  for (const k of ['version', 'training_note', 'customer_feedback', 'pending_issues']) if (k in b) d[k] = optText(b[k], 2000);
  if (b.employee_id) d.employee_id = (await activeUser(b.employee_id)).id;
  await update('projects', p.id, { delivery: json(d), ...touch(req) });
  await audit(req, 'delivery.update', 'project', p.id, b);
  return { ok: true };
})));
projects.post('/projects/:id/delivery/acceptance', need('delivery.manage', 'acceptance.record'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  inStage(p, 'ready_for_deployment');
  await recordAcceptance(req, p, 'delivery');
  return { ok: true };
})));
projects.post('/projects/:id/delivery/submit', need('delivery.manage'), h(async (req) => tx(async () => {
  const p = await projectFor(req.user, req.params.id, true);
  inStage(p, 'ready_for_deployment');
  const missing = (await deliveryChecklist(p)).filter((i) => !i.met);
  if (missing.length) throw bad(`Delivery is incomplete: ${missing.map((m) => m.label[0]).join(', ')}`, `Delivery অসম্পূর্ণ: ${missing.map((m) => m.label[1]).join(', ')}`, { missing: missing.map((m) => m.key) });
  await requestApproval(req, { type: 'delivery_acceptance', entity_type: 'project', entity_id: p.id, customer_id: p.customer_id, title: `${p.code} ${p.name}`, previous_status: p.stage, new_status: 'delivered' });
  return { ok: true };
})));
