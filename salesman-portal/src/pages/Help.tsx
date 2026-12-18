/** Help & Learning: step-by-step guides, scripts and the sales playbook, in Bengali and English. No PDF needed. */
import { Link, useParams } from 'react-router-dom';
import { BUSINESS_CATEGORIES, labelOf } from '../../../shared/core';
import { STAGE_KEYS, STAGE_TITLES } from '../../../shared/lifecycle';
import { DISCOVERY, HELP } from '../../../shared/playbook';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Empty } from '../ui';
import { StageGuideCard } from './Workspace';

const L2 = (en: string, bn: string) => [en, bn] as const;

export function Help() {
  const { tl } = useT();
  return (
    <>
      <h1>{tl(L2('Help & Learning', 'সাহায্য ও শেখা'))}</h1>
      <p className="muted">{tl(L2('Everything you need to do your job, step by step. Available any time, in both languages.', 'আপনার কাজের জন্য যা দরকার, ধাপে ধাপে। যেকোনো সময়, দুই ভাষাতেই।'))}</p>
      <Link to="/welcome" className="button primary block"><Icon name="play" size="sm" />{tl(L2('Replay the introduction and practice', 'পরিচিতি ও অনুশীলন আবার দেখুন'))}</Link>
      <h3>{tl(L2('How-to guides', 'কীভাবে করবেন'))}</h3>
      <div className="help-grid">{HELP.map((a) => <Link key={a.key} to={`/help/${a.key}`}><span className="ic"><Icon name={a.icon} /></span><span className="grow">{tl(a.title)}</span><Icon name="right" /></Link>)}</div>
      <h3>{tl(L2('Sales playbook by business type', 'ব্যবসার ধরন অনুযায়ী sales playbook'))}</h3>
      <div className="help-grid">{Object.keys(DISCOVERY).map((k) => <Link key={k} to={`/help/playbook-${k}`}><span className="ic"><Icon name="building" /></span><span className="grow">{tl(labelOf(BUSINESS_CATEGORIES, k))}</span><Icon name="right" /></Link>)}</div>
      <h3>{tl(L2('Every stage of the customer journey', 'গ্রাহক-যাত্রার প্রতিটি ধাপ'))}</h3>
      {STAGE_KEYS.map((k) => <StageGuideCard key={k} stage={k} open={false} />)}
    </>
  );
}

export function HelpArticle() {
  const { tl } = useT();
  const { key = '' } = useParams();
  const back = <Link to="/help" className="back"><Icon name="left" size="sm" />{tl(L2('Help & Learning', 'সাহায্য ও শেখা'))}</Link>;
  if (key.startsWith('playbook-')) {
    const cat = key.slice(9);
    const p = DISCOVERY[cat];
    if (!p) return <>{back}<Empty icon="help" title={tl(L2('Not found', 'পাওয়া যায়নি'))} /></>;
    return <>{back}<h1>{tl(labelOf(BUSINESS_CATEGORIES, cat))}</h1><Playbook category={cat} /></>;
  }
  const a = HELP.find((x) => x.key === key);
  if (!a) return <>{back}<Empty icon="help" title={tl(L2('Not found', 'পাওয়া যায়নি'))} /></>;
  return (
    <>
      {back}
      <h1>{tl(a.title)}</h1>
      <p className="muted" style={{ fontSize: '1.02rem' }}>{tl(a.intro)}</p>
      <ol className="steps-ol">{a.steps.map((s, i) => <li key={i}>{tl(s)}</li>)}</ol>
      {a.script && <div className="guide5"><div className="say"><div className="k"><Icon name="chat" size="sm" />{tl(L2('What to say', 'কী বলবেন'))}</div>{tl(a.script)}</div></div>}
    </>
  );
}

/** Opening line, discovery questions, objections and common questions for one business type. Used in Help and in the visit. */
export function Playbook({ category }: { category: string }) {
  const { tl } = useT();
  const p = DISCOVERY[category] ?? DISCOVERY.other;
  return (
    <div className="playbook">
      <div className="guide5"><div className="say"><div className="k"><Icon name="chat" size="sm" />{tl(L2('Opening line', 'শুরুর কথা'))}</div>{tl(p.opening)}</div></div>
      <h3>{tl(L2('Questions to ask', 'যা জিজ্ঞাসা করবেন'))}</h3>
      {p.groups.map((g, i) => <details key={i} open={i === 0}><summary>{tl(g.title)}</summary><ul>{g.fields.map((f) => <li key={f.key}>{tl(f.label)}</li>)}</ul></details>)}
      <h3>{tl(L2('If the customer says…', 'গ্রাহক যদি বলেন…'))}</h3>
      {p.objections.map((o, i) => <details key={i}><summary>{tl(o.says)}</summary><p className="reply">{tl(o.reply)}</p></details>)}
      <h3>{tl(L2('Common customer questions', 'গ্রাহকের সাধারণ প্রশ্ন'))}</h3>
      {p.faqs.map((o, i) => <details key={i}><summary>{tl(o.says)}</summary><p className="reply">{tl(o.reply)}</p></details>)}
      <h3>{tl(L2('Before you leave', 'যাওয়ার আগে'))}</h3>
      <ul>{p.next.map((n, i) => <li key={i}>{tl(n)}</li>)}</ul>
      <p className="xs muted">{tl(L2('Stages:', 'ধাপ:'))} {STAGE_KEYS.map((k) => tl(STAGE_TITLES[k])).join(' → ')}</p>
    </div>
  );
}
