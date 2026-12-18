/**
 * First-time guided introduction. Five screens: welcome, how it works, basic instructions, a safe practice exercise
 * and "ready". The practice uses a clearly labelled SAMPLE customer held only on this screen: it never calls a write
 * API, so it cannot create a lead, invoice, payment or customer message. Completion is stored on the server
 * (users.onboarded_at), so the tutorial does not repeat on another phone. It can be replayed from Help & Learning.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { ErrorBox, LangSwitch, useAction, useMe } from '../ui';

const L2 = (en: string, bn: string) => [en, bn] as const;
const JOURNEY = [L2('Lead', 'Lead'), L2('Contact', 'যোগাযোগ'), L2('Visit', 'Visit'), L2('Requirements', 'চাহিদা'), L2('Proposal', 'Proposal'), L2('Purchase', 'কেনা'), L2('Development', 'Development'), L2('Delivery', 'Delivery'), L2('Support', 'Support')];
const HOWTO: [string, readonly [string, string], readonly [string, string]][] = [
  ['users', L2('Find your customers', 'আপনার গ্রাহক খুঁজুন'), L2('“Customers” lists only the customers assigned to you.', '“গ্রাহক”-এ শুধু আপনার দায়িত্বের গ্রাহক থাকে।')],
  ['plus', L2('Add a new lead', 'নতুন Lead যোগ করুন'), L2('Tap “Add lead” on Home. Name, phone, category, city — done.', 'Home-এ “Lead যোগ করুন” চাপুন। নাম, phone, বিভাগ, শহর — ব্যস।')],
  ['calendar', L2('Schedule a visit or follow-up', 'Visit বা follow-up ঠিক করুন'), L2('Every conversation ends with a next date. The app reminds you.', 'প্রতিটি কথা শেষ হয় পরের তারিখ দিয়ে। App মনে করিয়ে দেবে।')],
  ['chat', L2('Record a conversation', 'কথোপকথন লিখুন'), L2('After each call or meeting, tap “Record conversation”.', 'প্রতিটি call বা meeting-এর পরে “কথোপকথন লিখুন” চাপুন।')],
  ['map', L2('Complete a customer visit', 'Customer visit সম্পূর্ণ করুন'), L2('The guided visit shows what to ask on every screen.', 'Guided visit প্রতিটি screen-এ কী জিজ্ঞাসা করবেন দেখায়।')],
  ['send', L2('Submit requirements', 'চাহিদা জমা দিন'), L2('Submit on the last visit step. Admin reviews it and you are notified.', 'Visit-এর শেষ ধাপে জমা দিন। Admin review করবেন, আপনি notification পাবেন।')],
];

export function Onboarding({ onFinish, replay }: { onFinish(at: string | null): void; replay?: boolean }) {
  const { tl } = useT();
  const me = useMe();
  const nav = useNavigate();
  const [i, setI] = useState(0);
  const [practice, setPractice] = useState({ first: '', outcome: '', answer: '', checked: false });
  const { busy, error, run } = useAction();
  const finish = () => run(async () => {
    const r = await api('/sp/onboarding', { done: true }, 'PUT');
    onFinish(r.onboarded_at);
    if (replay) nav('/help');
  });
  const practiceDone = practice.first === 'call' && !!practice.outcome && practice.answer.trim().length > 2 && practice.checked;
  const screens = [
    <>
      <div className="art"><Icon name="spark" size="lg" /></div>
      <h1>{tl(L2(`Welcome, ${me.name.split(' ')[0]}!`, `স্বাগতম, ${me.name.split(' ')[0]}!`))}</h1>
      <p style={{ fontSize: '1.05rem' }}>{tl(L2('Your job: turn interested businesses into happy eZentix customers.', 'আপনার কাজ: আগ্রহী ব্যবসাকে eZentix-এর খুশি গ্রাহকে পরিণত করা।'))}</p>
      <div className="panel">
        <b>{tl(L2('This app will help you:', 'এই app আপনাকে সাহায্য করবে:'))}</b>
        <ul className="howto">
          {[L2('Know exactly what to do next — every time', 'প্রতিবার ঠিক পরের কাজটি জানতে'), L2('Ask the right questions at every visit', 'প্রতিটি visit-এ সঠিক প্রশ্ন করতে'), L2('Never miss a follow-up', 'কোনো follow-up না ভুলতে'), L2('See each customer’s full journey', 'প্রতিটি গ্রাহকের পুরো যাত্রা দেখতে')].map((l, k) =>
            <li key={k}><span className="ic"><Icon name="check" size="sm" /></span><span>{tl(l)}</span></li>)}
        </ul>
      </div>
    </>,
    <>
      <div className="art"><Icon name="map" size="lg" /></div>
      <h1>{tl(L2('How it works', 'কীভাবে কাজ হয়'))}</h1>
      <p>{tl(L2('Every customer moves through the same journey. The app shows where each one is and what comes next.', 'প্রতিটি গ্রাহক একই পথে এগোন। App দেখায় কে কোথায় আছেন আর এরপর কী।'))}</p>
      <div className="flow">{JOURNEY.map((l, k) => <div key={k}><i>{k + 1}</i>{tl(l)}</div>)}</div>
      <div className="panel"><b>{tl(L2('You handle', 'আপনি সামলান'))}</b>: {tl(L2('lead, contact, visit, requirements and follow-ups.', 'Lead, যোগাযোগ, visit, চাহিদা ও follow-up।'))}<br />
        <b>{tl(L2('Admin decides', 'Admin ঠিক করেন'))}</b>: {tl(L2('prices, discounts, approvals and payments. The app always tells you when you are waiting for them.', 'দাম, discount, অনুমোদন ও payment। কখন তাঁদের অপেক্ষায় আছেন app সবসময় জানাবে।'))}</div>
    </>,
    <>
      <div className="art"><Icon name="book" size="lg" /></div>
      <h1>{tl(L2('The basics', 'মূল কাজগুলো'))}</h1>
      <ul className="howto">{HOWTO.map(([ic, title, text]) => <li key={ic}><span className="ic"><Icon name={ic} size="sm" /></span><div><b>{tl(title)}</b><p className="small" style={{ margin: 0 }}>{tl(text)}</p></div></li>)}</ul>
    </>,
    <>
      <h1>{tl(L2('Practice once', 'একবার অনুশীলন করুন'))}</h1>
      <p>{tl(L2('Try it with a sample customer. Nothing here is saved or sent to anyone.', 'একটি নমুনা গ্রাহক দিয়ে চেষ্টা করুন। এখানে কিছুই save হয় না বা কাউকে পাঠানো হয় না।'))}</p>
      <div className="practice" data-testid="practice">
        <span className="tag">{tl(L2('PRACTICE · SAMPLE CUSTOMER', 'অনুশীলন · নমুনা গ্রাহক'))}</span>
        <h2 style={{ margin: '8px 0 2px' }}>Sample Café</h2>
        <p className="muted small">{tl(L2('New lead · Kolkata · Restaurant', 'নতুন Lead · কলকাতা · Restaurant'))}</p>
        <h3>1. {tl(L2('What should you do first?', 'প্রথমে কী করবেন?'))}</h3>
        <div className="choice">
          {[['call', L2('Call them', 'Call করুন')], ['quote', L2('Send a price', 'দাম পাঠান')]].map(([k, l]) => <button key={k as string} type="button" aria-pressed={practice.first === k} onClick={() => setPractice({ ...practice, first: k as string })}>{tl(l as any)}</button>)}
        </div>
        {practice.first === 'quote' && <p className="alert warn small">{tl(L2('Not yet — prices come later and are approved by Admin. First, call and understand their business.', 'এখনই নয় — দাম পরে আসে, Admin অনুমোদন দেন। আগে call করে ব্যবসা বুঝুন।'))}</p>}
        {practice.first === 'call' && <>
          <p className="alert good small">{tl(L2('Right! The app’s “next best action” would say the same.', 'ঠিক! App-এর “পরের সেরা কাজ”-ও তাই বলত।'))}</p>
          <h3>2. {tl(L2('You called. What happened?', 'Call করলেন। কী হল?'))}</h3>
          <div className="choice">{[['interested', L2('Interested', 'আগ্রহী')], ['call_back', L2('Call back later', 'পরে call')]].map(([k, l]) => <button key={k as string} type="button" aria-pressed={practice.outcome === k} onClick={() => setPractice({ ...practice, outcome: k as string })}>{tl(l as any)}</button>)}</div>
        </>}
        {practice.outcome && <>
          <h3>3. {tl(L2('Visit question: “How do customers place orders today?”', 'Visit-এর প্রশ্ন: “এখন গ্রাহক কীভাবে order দেন?”'))}</h3>
          <input aria-label={tl(L2('Practice answer', 'অনুশীলনের উত্তর'))} value={practice.answer} onChange={(e) => setPractice({ ...practice, answer: e.target.value })} placeholder={tl(L2('e.g. Waiter writes on paper', 'যেমন: Waiter কাগজে লেখেন'))} />
          <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={practice.checked} onChange={(e) => setPractice({ ...practice, checked: e.target.checked })} /><span>{tl(L2('I read the answer back to the customer', 'উত্তরটি গ্রাহককে পড়ে শুনিয়েছি'))}</span></label>
        </>}
        {practiceDone && <div className="alert good"><Icon name="check" /><div className="grow"><b>{tl(L2('Step completed', 'ধাপ সম্পূর্ণ'))}</b><p className="small">{tl(L2('In a real visit, the server checks your answers before the step turns green.', 'আসল visit-এ ধাপ সবুজ হওয়ার আগে server আপনার উত্তর যাচাই করে।'))}</p></div></div>}
      </div>
    </>,
    <>
      <div className="art" style={{ background: 'rgba(74,222,128,.2)' }}><Icon name="check" size="lg" /></div>
      <h1>{tl(L2('You’re ready.', 'আপনি তৈরি।'))}</h1>
      <p style={{ fontSize: '1.05rem' }}>{tl(L2('Let’s start your first customer activity. Home will always show your next best action.', 'চলুন প্রথম কাজ শুরু করি। Home-এ সবসময় আপনার পরের সেরা কাজ দেখাবে।'))}</p>
      <div className="panel"><Icon name="book" size="sm" /> {tl(L2('Need a refresher? Profile → Help & Learning, any time.', 'আবার দেখতে চান? যেকোনো সময় Profile → সাহায্য ও শেখা।'))}</div>
      <ErrorBox error={error} />
    </>,
  ];
  const last = i === screens.length - 1;
  return (
    <div className="ob" style={replay ? { position: 'fixed', inset: 0, zIndex: 90, overflowY: 'auto' } : undefined} data-testid="onboarding">
      <div className="ob-head"><div className="ob-dots" aria-label={`${i + 1} / ${screens.length}`}>{screens.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}</div><LangSwitch /></div>
      <div className="ob-body">{screens[i]}</div>
      <div className="ob-foot">
        {i > 0 ? <button type="button" className="ghost" onClick={() => setI(i - 1)}>{tl(L2('Back', 'ফিরুন'))}</button>
          : <button type="button" className="ghost" onClick={finish} disabled={busy}>{tl(L2('Skip', 'বাদ দিন'))}</button>}
        {last ? <button type="button" className="primary" onClick={finish} disabled={busy}>{tl(L2('Start working', 'কাজ শুরু করুন'))}</button>
          : <button type="button" className="primary" onClick={() => { setI(i + 1); window.scrollTo(0, 0); }}>{i === 0 ? tl(L2('Start setup', 'শুরু করুন')) : i === 3 && !practiceDone ? tl(L2('Skip practice', 'অনুশীলন বাদ দিন')) : tl(L2('Next', 'পরের'))}</button>}
      </div>
    </div>
  );
}
