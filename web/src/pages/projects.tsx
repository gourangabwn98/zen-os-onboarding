import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ActionForm, Badge, Btn, Card, Facts, Loading, Page, Table, Tabs, api, day, field, money, useLoad, useMe, useT, when } from '../ui';
import { ProjectDocsCard } from './customerportal';
import { CONFIRM_METHOD, CR_STATUS, DEFECT_STATUS, PRIORITY, PROJECT_STAGES, ROLES, TASK_STATUS, TEST_RESULT, labelOf } from '../../../shared/core';

const Progress = ({ value }: { value: number }) => {
  const t = useT();
  return <div title={t('Share of tasks marked done', 'কত শতাংশ task শেষ')}><div className="progress"><i style={{ width: `${value}%` }} /></div><small>{t('Tasks done', 'Task শেষ')} {value}%</small></div>;
};

export function Projects() {
  const t = useT();
  const { data, error } = useLoad<any[]>('/projects', { cache: true });
  return (
    <Page title={t('Projects', 'Project')} sub={t('A project is created from an approved agreement.', 'অনুমোদিত agreement থেকে project তৈরি হয়।')}>
      <Card>{!data ? <Loading error={error} /> : <Table rows={data} to={(p) => `/projects/${p.id}`} columns={[{ head: 'Code', cell: (p) => <b>{p.code}</b> }, { head: t('Restaurant', 'Restaurant'), cell: (p) => p.restaurant_name }, { head: t('Stage', 'ধাপ'), cell: (p) => <Badge value={p.stage} options={PROJECT_STAGES} /> }, { head: 'PM', cell: (p) => p.pm_name }, { head: t('Target', 'লক্ষ্য'), cell: (p) => day(p.target_date) }, { head: t('Progress', 'অগ্রগতি'), cell: (p) => <Progress value={p.progress} /> }]} />}</Card>
    </Page>
  );
}

function Checklist({ items, toggle }: { items: any[]; toggle?: (key: string, v: boolean) => Promise<unknown> }) {
  const t = useT();
  return <ul className="checklist">{items.map((i) => <li key={i.key} className={i.met ? 'met' : ''}>
    <span className="mark" aria-label={i.met ? 'done' : 'not done'}>{i.met ? '✓' : '✕'}</span>
    <span style={{ flex: 1 }}>{t(i.label)} {i.auto && <small className="muted">({t('checked by the system', 'system নিজে যাচাই করে')})</small>}{!i.mandatory && <small className="muted"> ({t('optional', 'ঐচ্ছিক')})</small>}</span>
    {!i.auto && toggle && <input type="checkbox" data-testid={`check-${i.key}`} aria-label={t(i.label)} checked={i.met} onChange={(e) => toggle(i.key, e.target.checked)} />}
  </li>)}</ul>;
}

const NEXT: Record<string, [string, string, string][]> = {
  planning: [['development', 'Start development', 'Development শুরু']],
  development: [['internal_testing', 'Send to internal testing', 'ভেতরের testing-এ পাঠান']],
  internal_testing: [['customer_demo', 'Ready for customer demo', 'গ্রাহক demo-র জন্য তৈরি'], ['development', 'Back to development', 'Development-এ ফেরত']],
  customer_demo: [['customer_review', 'Start customer review', 'গ্রাহকের review শুরু']],
  revision: [['development', 'Back to development', 'Development-এ ফেরত'], ['internal_testing', 'Send to internal testing', 'ভেতরের testing-এ পাঠান']],
};

export function Project() {
  const t = useT();
  const { id } = useParams();
  const { can, options, me } = useMe();
  const { data: d, error, reload } = useLoad(`/projects/${id}`);
  const [tab, setTab] = useState('overview');
  if (!d) return <Loading error={error} />;
  const p = d.project;
  const post = (path: string, body: object = {}) => api(path, body).then(reload);
  const patch = (path: string, body: object) => api(path, body, 'PATCH').then(reload);
  const reqOptions = d.requirements.map((r: any) => [String(r.id), [`${r.code} ${r.title}`, `${r.code} ${r.title}`]] as const);
  const upload = { customerId: d.customer.id, entity: 'project', entityId: p.id };
  const confirmFields = [field('confirmed_by', 'Customer’s name', 'গ্রাহকের নাম', 'text', { required: true }), field('method', 'How they confirmed', 'কীভাবে নিশ্চিত করলেন', 'select', { options: CONFIRM_METHOD, required: true }), field('file', 'Written confirmation', 'লিখিত নিশ্চিতকরণ', 'file')];
  const person = (idValue: number) => d.team.find((u: any) => u.id === idValue)?.name ?? options().find((o) => o[0] === String(idValue))?.[1][0];
  const tabs: [string, string][] = [['overview', t('Handover & stage', 'Handover ও ধাপ')], ['tasks', t('Tasks', 'Task')], ['qa', 'QA'], ['acceptance', t('Demo & acceptance', 'Demo ও গ্রহণ')], ['changes', t('Defects & changes', 'Defect ও change')], ['delivery', t('Delivery', 'Delivery')]];

  return (
    <Page title={`${p.code} · ${d.customer.restaurant_name}`} sub={<><Badge value={p.stage} options={PROJECT_STAGES} /> {t('Target', 'লক্ষ্য')}: {day(p.target_date)}</>} actions={<><Progress value={p.progress} /><Link className="button" to={`/customers/${d.customer.id}`}>{t('Customer', 'গ্রাহক')}</Link></>}>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {tab === 'overview' && <>
        <ProjectDocsCard projectId={p.id} links={p.links} />
        <Card title={t('Stage', 'ধাপ')}>
          {['delivered', 'cancelled'].includes(p.stage) && <p className="muted">{t('No further stage actions.', 'আর কোনো ধাপ বাকি নেই।')}</p>}
          <div className="actions">
            {can('project.manage') && NEXT[p.stage]?.map(([to, en, bn]) => <Btn key={to} kind={to === NEXT[p.stage][0][0] ? 'primary' : undefined} onClick={() => post(`/projects/${p.id}/stage`, { to })}>{t(en, bn)}</Btn>)}
            {p.stage === 'approved' && can('project.manage') && <Btn kind="primary" onClick={() => post(`/projects/${p.id}/release`)}>{t('Ask for release approval', 'Release অনুমোদন চান')}</Btn>}
            {can('project.manage') && !['delivered', 'cancelled', 'on_hold'].includes(p.stage) && <ActionForm label={t('Hold or cancel', 'স্থগিত বা বাতিল')} fields={[field('to', 'Action', 'কী করবেন', 'select', { options: PROJECT_STAGES.filter((o) => ['on_hold', 'cancelled'].includes(o[0])), required: true }), field('reason', 'Reason', 'কারণ', 'textarea', { required: true })]} submit={(v) => post(`/projects/${p.id}/stage`, v)} />}
            {p.stage === 'on_hold' && can('project.manage') && <Btn onClick={() => post(`/projects/${p.id}/stage`, { to: p.held_from })}>{t('Resume', 'আবার শুরু')}</Btn>}
          </div>
          {d.approvals.some((a: any) => a.decision === 'pending') && <div className="alert warn"><Link to="/approvals">{t('An approval is waiting.', 'একটি অনুমোদন অপেক্ষায় আছে।')}</Link></div>}
          {d.release_blockers.length > 0 && !['not_started', 'planning', 'delivered'].includes(p.stage) && <div className="alert info"><b>{t('Before release', 'Release-এর আগে')}:</b><ul>{d.release_blockers.map((b: any, i: number) => <li key={i}>{t(b)}</li>)}</ul></div>}
        </Card>
        <Card title={t('Sales to development handover', 'বিক্রি থেকে development handover')}>
          <Facts items={[['Project Manager', person(p.pm_id)], ['Technical Lead', person(p.tl_id)], ['Developer', person(p.developer_id)], [t('Target delivery', 'Delivery-র লক্ষ্য'), day(p.target_date)]]} />
          {can('handover.manage', 'project.manage') && <div className="actions"><ActionForm label={t('Assign people and date', 'লোক ও তারিখ ঠিক করুন')} name="people" fields={[field('pm_id', 'Project Manager', 'Project Manager', 'select', { options: options('pm', 'super_admin', 'admin') }), field('tl_id', 'Technical Lead', 'Technical Lead', 'select', { options: options('tech_lead', 'super_admin') }), field('developer_id', 'Developer', 'Developer', 'select', { options: options('developer', 'tech_lead') }), field('target_date', 'Target delivery date', 'Delivery-র লক্ষ্য তারিখ', 'date')]} initial={{ pm_id: String(p.pm_id ?? ''), tl_id: String(p.tl_id ?? ''), developer_id: String(p.developer_id ?? ''), target_date: p.target_date ?? '' }} submit={(v) => patch(`/projects/${p.id}`, v)} /></div>}
          <Checklist items={d.handover} toggle={p.stage === 'not_started' && can('handover.manage') ? (k, v) => patch(`/projects/${p.id}`, { checks: { [k]: v } }) : undefined} />
          {p.stage === 'not_started' && can('handover.manage') && <div className="actions"><Btn kind="primary" onClick={() => post(`/projects/${p.id}/handover/submit`)}>{t('Submit handover for approval', 'Handover অনুমোদনে পাঠান')}</Btn></div>}
          {p.handover_at && <div className="alert good">{t('Handover approved', 'Handover অনুমোদিত')} · {day(p.handover_at)}</div>}
        </Card>
        <Card title={t('Team', 'Team')}>
          <p>{d.team.map((u: any) => `${u.name} (${t(labelOf(ROLES, u.role))})`).join(', ') || '—'}</p>
          {can('customers.assign') && <div className="actions"><ActionForm label={t('Add to team (needed for QA engineers)', 'Team-এ যোগ করুন (QA engineer-দের জন্য লাগে)')} name="team" fields={[field('user_id', 'Employee', 'কর্মী', 'select', { options: options(), required: true })]} submit={(v) => post(`/customers/${d.customer.id}/assign`, { ...v, as: 'team' })} /></div>}
        </Card>
      </>}

      {tab === 'tasks' && <>
        <Card title={t('Milestones', 'Milestone')}>
          <Table rows={d.milestones} columns={[{ head: 'Milestone', cell: (m: any) => m.title }, { head: t('Due', 'তারিখ'), cell: (m: any) => day(m.due) }, { head: t('Done', 'শেষ'), cell: (m: any) => <input type="checkbox" aria-label={m.title} checked={m.done} disabled={!can('project.manage')} onChange={(e) => patch(`/milestones/${m.id}`, { done: e.target.checked })} /> }]} />
          {can('project.manage') && <div className="actions"><ActionForm label={t('Add milestone', 'Milestone যোগ')} fields={[field('title', 'Title', 'শিরোনাম', 'text', { required: true }), field('due', 'Due', 'তারিখ', 'date')]} submit={(v) => post(`/projects/${p.id}/milestones`, v)} /></div>}
        </Card>
        <Card title={t('Tasks', 'Task')}>
          <Table rows={d.tasks} columns={[
            { head: t('Task', 'Task'), cell: (x: any) => <>{x.parent_id && '↳ '}<b>{x.title}</b><div className="muted">{x.requirement_code}{x.depends_on && ` · ${t('after', 'পরে')} #${x.depends_on}`} #{x.id}</div>{x.blocked_reason && x.status === 'blocked' && <div className="alert bad">{x.blocked_reason}</div>}</> },
            { head: t('Assignee', 'দায়িত্বে'), cell: (x: any) => x.assignee_name }, { head: t('Priority', 'গুরুত্ব'), cell: (x: any) => <Badge value={x.priority} options={PRIORITY} /> }, { head: t('Due', 'তারিখ'), cell: (x: any) => day(x.due) }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <Badge value={x.status} options={TASK_STATUS} /> },
            { head: '', cell: (x: any) => (can('project.manage') || x.assignee_id === me.id) && <ActionForm label={t('Update', 'Update')} name={`task-${x.id}`} fields={[field('status', 'Status', 'অবস্থা', 'select', { options: TASK_STATUS, required: true }), field('blocked_reason', 'What is blocking it', 'কী আটকে রেখেছে', 'textarea', { showIf: { key: 'status', in: ['blocked'] } })]} initial={{ status: x.status }} submit={(v) => patch(`/tasks/${x.id}`, v)} /> },
          ]} />
          {can('project.manage') && <div className="actions"><ActionForm label={t('Add task', 'Task যোগ করুন')} name="task" fields={[field('title', 'Title', 'শিরোনাম', 'text', { required: true }), field('assignee_id', 'Assignee', 'কাকে', 'select', { options: options() }), field('requirement_id', 'CRD requirement', 'CRD-র চাহিদা', 'select', { options: reqOptions }), field('parent_id', 'Subtask of', 'কোন task-এর অংশ', 'select', { options: d.tasks.filter((x: any) => !x.parent_id).map((x: any) => [String(x.id), [x.title, x.title]]) }), field('depends_on', 'Depends on', 'কোনটির ওপর নির্ভর', 'select', { options: d.tasks.map((x: any) => [String(x.id), [x.title, x.title]]) }), field('due', 'Due', 'তারিখ', 'date'), field('priority', 'Priority', 'গুরুত্ব', 'select', { options: PRIORITY })]} initial={{ priority: 'medium' }} submit={(v) => post(`/projects/${p.id}/tasks`, v)} /></div>}
        </Card>
        <Card title={t('Comments', 'মন্তব্য')}>
          <ul className="timeline">{d.comments.map((c: any) => <li key={c.id}>{c.body}<div className="muted">{c.user_name} · {when(c.created_at)}</div></li>)}</ul>
          <ActionForm label={t('Add comment', 'মন্তব্য যোগ')} fields={[field('body', 'Comment', 'মন্তব্য', 'textarea', { required: true })]} submit={(v) => post(`/projects/${p.id}/comments`, v)} />
        </Card>
      </>}

      {tab === 'qa' && <Card title={t('Test cases (linked to approved requirements)', 'Test case (অনুমোদিত চাহিদার সঙ্গে যুক্ত)')}>
        <Table rows={d.tests} columns={[
          { head: t('Scenario', 'Scenario'), cell: (x: any) => <><b>{x.scenario}</b><div className="muted">{x.requirement_code} · {t('Expected', 'প্রত্যাশিত')}: {x.expected}</div>{x.actual && <div>{t('Actual', 'আসল')}: {x.actual}</div>}</> },
          { head: 'Severity', cell: (x: any) => <Badge value={x.severity} options={PRIORITY} /> }, { head: t('Result', 'ফলাফল'), cell: (x: any) => <><Badge value={x.result} options={TEST_RESULT} /><div className="muted">{x.tested_by_name} {x.tested_at && day(x.tested_at)}</div></> },
          { head: '', cell: (x: any) => can('qa.manage') && <ActionForm label={t('Record result', 'ফলাফল লিখুন')} name={`result-${x.id}`} upload={upload} fields={[field('result', 'Result', 'ফলাফল', 'select', { options: TEST_RESULT, required: true }), field('actual', 'What actually happened', 'আসলে কী হল', 'textarea'), field('severity', 'Severity', 'Severity', 'select', { options: PRIORITY }), field('file', 'Evidence (optional)', 'প্রমাণ (ঐচ্ছিক)', 'file')]} initial={{ severity: x.severity }} submit={(v) => post(`/tests/${x.id}/result`, v)} /> },
        ]} />
        {can('qa.manage') && <div className="actions"><ActionForm label={t('Add test case', 'Test case যোগ করুন')} name="test" fields={[field('requirement_id', 'Requirement', 'চাহিদা', 'select', { options: reqOptions, required: true }), field('scenario', 'Scenario', 'Scenario', 'textarea', { required: true }), field('expected', 'Expected result', 'প্রত্যাশিত ফলাফল', 'textarea', { required: true }), field('severity', 'Severity', 'Severity', 'select', { options: PRIORITY })]} initial={{ severity: 'medium' }} submit={(v) => post(`/projects/${p.id}/tests`, v)} /></div>}
      </Card>}

      {tab === 'acceptance' && <>
        <Card title={t('Customer demonstrations', 'গ্রাহক demo')}>
          <Table rows={d.demos} columns={[{ head: t('Date', 'তারিখ'), cell: (x: any) => day(x.held_on) }, { head: t('Attendees', 'উপস্থিত'), cell: (x: any) => x.attendees }, { head: t('Feedback', 'মতামত'), cell: (x: any) => x.feedback }]} />
          {can('acceptance.record') && ['customer_demo', 'customer_review'].includes(p.stage) && <div className="actions"><ActionForm label={t('Record demo', 'Demo লিখুন')} name="demo" fields={[field('held_on', 'Date', 'তারিখ', 'date', { required: true }), field('attendees', 'Attendees', 'কে কে ছিলেন', 'text', { required: true }), field('feedback', 'Feedback', 'মতামত', 'textarea', { required: true })]} submit={(v) => post(`/projects/${p.id}/demos`, v)} /></div>}
        </Card>
        <Card title={t('Customer acceptance (separate from QA)', 'গ্রাহকের গ্রহণ (QA থেকে আলাদা)')}>
          <Table rows={d.acceptances} columns={[{ head: t('Type', 'ধরন'), cell: (x: any) => (x.stage === 'result' ? t('Result', 'ফলাফল') : 'Delivery') }, { head: t('Accepted?', 'গ্রহণ?'), cell: (x: any) => <Badge value={x.accepted ? 'yes' : 'no'} /> }, { head: t('By', 'কে'), cell: (x: any) => `${x.confirmed_by} · ${day(x.created_at)}` }, { head: t('Note', 'নোট'), cell: (x: any) => x.note }]} />
          {can('acceptance.record') && p.stage === 'customer_review' && <div className="actions"><ActionForm kind="primary" label={t('Record customer acceptance', 'গ্রাহকের সিদ্ধান্ত লিখুন')} name="acceptance" upload={upload} fields={[field('accepted', 'The customer accepts the result', 'গ্রাহক ফলাফল গ্রহণ করেছেন', 'check'), ...confirmFields, field('note', 'What was not accepted', 'কী গ্রহণ করেননি', 'textarea')]} submit={(v) => post(`/projects/${p.id}/acceptance`, v)} /></div>}
        </Card>
      </>}

      {tab === 'changes' && <>
        <div className="alert info">{t('Defect: something in the approved CRD does not work. It is not charged automatically. Change request: something new or outside the CRD. It is never added without approval.', 'Defect: অনুমোদিত CRD-র কিছু ঠিকমতো কাজ করছে না। এর জন্য নিজে থেকে টাকা ধরা হয় না। Change request: CRD-র বাইরের নতুন কিছু। অনুমোদন ছাড়া কখনো যোগ করা হয় না।')}</div>
        {can('change.manage', 'project.manage', 'acceptance.record') && <Card><ActionForm label={t('Report a defect or a new request', 'Defect বা নতুন অনুরোধ লিখুন')} name="issue" fields={[field('kind', 'What is it?', 'এটা কী?', 'select', { options: [['defect', ['Defect (fails approved behaviour)', 'Defect (অনুমোদিত কাজ ঠিক হচ্ছে না)']], ['change', ['Change request (new or outside scope)', 'Change request (নতুন বা পরিধির বাইরে)']]], required: true }), field('requirement_id', 'Which approved requirement fails?', 'কোন অনুমোদিত চাহিদা ব্যর্থ?', 'select', { options: reqOptions, showIf: { key: 'kind', in: ['defect'] } }), field('severity', 'Severity', 'Severity', 'select', { options: PRIORITY, showIf: { key: 'kind', in: ['defect'] } }), field('title', 'Title', 'শিরোনাম', 'text', { required: true }), field('description', 'Description', 'বিবরণ', 'textarea', { required: true })]} submit={(v) => post(`/projects/${p.id}/issues`, v)} /></Card>}
        <Card title="Defect"><Table rows={d.defects} columns={[{ head: t('Title', 'শিরোনাম'), cell: (x: any) => <><b>{x.title}</b><div className="muted">{x.requirement_code} · {x.source === 'qa' ? 'QA' : t('Customer', 'গ্রাহক')}</div><div>{x.description}</div></> }, { head: 'Severity', cell: (x: any) => <Badge value={x.severity} options={PRIORITY} /> }, { head: t('Status', 'অবস্থা'), cell: (x: any) => <Badge value={x.status} options={DEFECT_STATUS} /> }, { head: '', cell: (x: any) => <div className="actions">{x.status === 'open' && can('task.update', 'project.manage') && <Btn onClick={() => patch(`/defects/${x.id}`, { status: 'fixed' })}>{t('Mark fixed', '“ঠিক করা” লিখুন')}</Btn>}{x.status === 'fixed' && can('qa.manage') && <><Btn onClick={() => patch(`/defects/${x.id}`, { status: 'verified' })}>{t('Verify', 'যাচাই')}</Btn><Btn onClick={() => patch(`/defects/${x.id}`, { status: 'open' })}>{t('Reopen', 'আবার খুলুন')}</Btn></>}</div> }]} /></Card>
        <Card title="Change request">
          {!d.changes.length && <p className="empty">{t('No change requests.', 'কোনো change request নেই।')}</p>}
          {d.changes.map((c: any) => <ChangeRequest key={c.id} c={c} upload={upload} reload={reload} />)}
        </Card>
      </>}

      {tab === 'delivery' && <>
        <Card title={t('Delivery checklist', 'Delivery checklist')}>
          <Checklist items={d.delivery} toggle={p.stage === 'ready_for_deployment' && can('delivery.manage') ? (k, v) => patch(`/projects/${p.id}/delivery`, { [k]: v }) : undefined} />
          {p.stage === 'ready_for_deployment' && <div className="actions">
            {can('delivery.manage') && <ActionForm label={t('Delivery details', 'Delivery-র বিবরণ')} name="delivery" fields={[field('delivery_date', 'Delivery date', 'Delivery-র তারিখ', 'date'), field('version', 'Delivered version', 'কোন version'), field('employee_id', 'Delivered by', 'কে delivery দিলেন', 'select', { options: options() }), field('training_note', 'Training record', 'প্রশিক্ষণের record', 'textarea'), field('customer_feedback', 'Customer feedback', 'গ্রাহকের মতামত', 'textarea'), field('pending_issues', 'Pending issues', 'বাকি সমস্যা', 'textarea')]} initial={{ ...p.delivery, employee_id: String(p.delivery.employee_id ?? '') }} submit={(v) => patch(`/projects/${p.id}/delivery`, v)} />}
            {can('delivery.manage', 'acceptance.record') && <ActionForm label={t('Record delivery acceptance', 'Delivery গ্রহণ লিখুন')} name="delivery-acceptance" upload={upload} fields={[field('accepted', 'The customer accepts the delivery', 'গ্রাহক delivery গ্রহণ করেছেন', 'check'), ...confirmFields, field('note', 'Note', 'নোট', 'textarea')]} submit={(v) => post(`/projects/${p.id}/delivery/acceptance`, v)} />}
            {can('delivery.manage') && <Btn kind="primary" onClick={() => post(`/projects/${p.id}/delivery/submit`)}>{t('Submit delivery for approval', 'Delivery অনুমোদনে পাঠান')}</Btn>}
          </div>}
          {p.stage !== 'ready_for_deployment' && p.stage !== 'delivered' && <p className="muted">{t('Delivery opens after release approval.', 'Release অনুমোদনের পর delivery খোলে।')}</p>}
          {p.stage === 'delivered' && <Facts items={[[t('Delivered', 'Delivery'), day(p.delivery.delivery_date)], ['Version', p.delivery.version], [t('Training', 'প্রশিক্ষণ'), p.delivery.training_note], [t('Pending issues', 'বাকি সমস্যা'), p.delivery.pending_issues]]} />}
        </Card>
      </>}
    </Page>
  );
}

function ChangeRequest({ c, upload, reload }: { c: any; upload: { customerId: number; entity: string; entityId: number }; reload(): void }) {
  const t = useT();
  const { can, options } = useMe();
  const advance = (body: object) => api(`/changes/${c.id}/advance`, body).then(reload);
  const note = field('note', 'Note', 'নোট', 'textarea', { required: true });
  const confirm = [field('confirmed_by', 'Customer’s name', 'গ্রাহকের নাম', 'text', { required: true }), field('method', 'How they confirmed', 'কীভাবে নিশ্চিত করলেন', 'select', { options: CONFIRM_METHOD, required: true }), field('file', 'Written confirmation', 'লিখিত নিশ্চিতকরণ', 'file', { required: true })];
  const steps: Record<string, [string[], string, ReturnType<typeof field>[]]> = {
    raised: [['project.manage'], t('PM scope review', 'PM-এর পরিধি review'), [note]],
    scope_review: [['requirements.assess'], t('Feasibility review', 'Feasibility review'), [note]],
    feasibility: [['project.manage'], t('Estimate cost and time', 'খরচ ও সময় হিসাব'), [field('cost_impact', 'Extra cost (₹)', 'বাড়তি খরচ (₹)', 'number', { required: true }), field('days_impact', 'Extra days', 'বাড়তি দিন', 'number', { required: true })]],
    estimated: [['change.manage'], t('Send for management approval', 'Management অনুমোদনে পাঠান'), []],
    customer_review: [['acceptance.record', 'change.manage'], t('Record customer approval', 'গ্রাহকের অনুমোদন লিখুন'), [...confirm, field('acceptance', 'Acceptance criteria for this change', 'এই change-এর গ্রহণের শর্ত', 'textarea')]],
    customer_approved: [['project.manage'], t('Assign development', 'Developer দিন'), [field('developer_id', 'Developer', 'Developer', 'select', { options: options('developer', 'tech_lead'), required: true })]],
    in_development: [['qa.manage'], t('QA verified', 'QA যাচাই হয়েছে'), []],
    qa_verified: [['acceptance.record', 'change.manage'], t('Customer accepts the change', 'গ্রাহক change গ্রহণ করেছেন'), confirm],
  };
  const step = steps[c.status];
  return (
    <div className="module" data-testid="change-request">
      <div className="row"><b>{c.number} · {c.title}</b><Badge value={c.status} options={CR_STATUS} /></div>
      <p>{c.description}</p>
      {(c.cost_impact !== null || c.days_impact !== null) && <p className="muted">{t('Impact', 'প্রভাব')}: {c.cost_impact !== null && money(c.cost_impact)} · {c.days_impact} {t('days', 'দিন')}</p>}
      <details><summary>{t('History', 'ইতিহাস')}</summary><ul className="timeline">{c.history.map((h: any, i: number) => <li key={i}>{t(labelOf(CR_STATUS, h.to))}{h.note && ` — ${h.note}`}<div className="muted">{h.by} · {when(h.at)}</div></li>)}</ul></details>
      <div className="actions">
        {step && can(...step[0]) && (step[2].length ? <ActionForm label={step[1]} name={`cr-${c.status}`} upload={upload} fields={step[2]} submit={advance} /> : <Btn onClick={() => advance({})}>{step[1]}</Btn>)}
        {['raised', 'scope_review', 'feasibility', 'estimated', 'customer_review'].includes(c.status) && can('change.manage', 'project.manage') && <ActionForm kind="danger" label={t('Reject', 'বাতিল')} fields={[note]} submit={(v) => advance({ ...v, reject: true })} />}
      </div>
    </div>
  );
}
