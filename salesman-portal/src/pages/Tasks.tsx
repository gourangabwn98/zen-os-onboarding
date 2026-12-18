/**
 * Task Center: one calculated next action per customer (GET /sp/tasks), grouped by category.
 * "Today" holds anything urgent, due today or overdue that is the salesperson's own job. Waiting tasks say who
 * the customer is waiting for and, when the salesperson cannot act, exactly why.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TASK_CATEGORIES, TASK_CATEGORY_LABEL, type TaskCategory } from '../../../shared/lifecycle';
import { TaskCard } from '../actions';
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Empty, Loading } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;

export function Tasks() {
  const { tl } = useT();
  const [params, setParams] = useSearchParams();
  const sel = (params.get('cat') as TaskCategory) ?? 'today';
  const [limit, setLimit] = useState(30);
  useEffect(() => setLimit(30), [sel]);
  // Only the chosen category is downloaded (30 at a time); the server sends the counts for every tab.
  const { data: d, error, reload } = useLoad(`/sp/tasks?cat=${(TASK_CATEGORIES as readonly string[]).includes(sel) ? sel : 'today'}&limit=${limit}`, { cache: true, keepPrevious: limit > 30 });
  if (!d) return <><h1>{tl(L2('Tasks', 'কাজ'))}</h1><Loading error={error} onRetry={reload} /></>;
  const counts = d.counts as Record<TaskCategory, number>;
  const cats = TASK_CATEGORIES.filter((c) => c === 'today' || counts[c] > 0);
  const cat = cats.includes(sel) ? sel : 'today';
  const list: any[] = d.tasks;
  const mine = list.filter((t) => t.action.owner === 'me');
  const waiting = list.filter((t) => t.action.owner !== 'me');
  return (
    <>
      <h1>{tl(L2('Tasks', 'কাজ'))}</h1>
      <p className="muted small">{tl(L2('Calculated from each customer’s real status. Finish a task and the next one appears by itself.', 'প্রতিটি গ্রাহকের আসল অবস্থা থেকে হিসাব করা। একটি কাজ শেষ করলে পরেরটি নিজেই আসবে।'))}</p>
      <div className="chips" role="tablist" aria-label={tl(L2('Task categories', 'কাজের বিভাগ'))}>
        {cats.map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setParams(c === 'today' ? {} : { cat: c }, { replace: true })}>{tl(TASK_CATEGORY_LABEL[c])} <span className="n">{counts[c]}</span></button>)}
      </div>
      {!list.length ? <Empty icon="check" title={cat === 'today' ? tl(L2('Nothing urgent today', 'আজ জরুরি কিছু নেই')) : tl(L2('No tasks here', 'এখানে কোনো কাজ নেই'))}
        text={cat === 'today' ? tl(L2('Check the other categories, or add a new lead.', 'অন্য বিভাগগুলো দেখুন, বা নতুন Lead যোগ করুন।')) : undefined} /> : <>
        {mine.length > 0 && <ul className="list">{mine.map((t) => <TaskCard key={t.customer.id} item={t} today={d.today} onDone={reload} />)}</ul>}
        {waiting.length > 0 && <>
          <h3>{tl(L2('Waiting for someone else', 'অন্য কারো অপেক্ষায়'))}</h3>
          <ul className="list">{waiting.map((t) => <TaskCard key={t.customer.id} item={t} today={d.today} onDone={reload} />)}</ul>
        </>}
        {list.length < d.total && <button type="button" className="block" onClick={() => setLimit(limit + 30)}>{tl(L2(`Load more (${d.total - list.length} more)`, `আরও দেখুন (আরও ${d.total - list.length}টি)`))}</button>}
      </>}
    </>
  );
}
