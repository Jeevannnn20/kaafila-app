'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { submitAnswerAction, confirmAnswerAction, editAnswerAction, deferAnswerAction } from '@/app/actions';
import { dealBreakers, formatINR, splitIdealDay } from '@/lib/shared/intake';
import { track } from '@/lib/client/analytics';
import { Track } from './analytics';
import { AutoRefresh } from './board-controls';
import type { PrivateView, MemberStatus } from '@/lib/server/types';
import type { OwnAnswer } from '@/lib/server/screens';
export function PrivateIntake({ token, own }: { token: string; own: { name: string; status: MemberStatus; input: OwnAnswer | null; privateView: PrivateView | null; hasOptions: boolean } }) {
  const [view, setView] = useState<'form' | 'readback' | 'done'>(own.status === 'CONFIRMED' ? 'done' : own.status === 'ANSWERED' && own.input?.ceiling_inr ? 'readback' : 'form');
  const [budget, setBudget] = useState(own.input?.ceiling_inr ? String(own.input.ceiling_inr) : '');
  const [tags, setTags] = useState<string[]>(own.input?.deal_breakers || []);
  const initialDay = splitIdealDay(own.input?.ideal_day || null);
  const [day, setDay] = useState(initialDay.day); const [extra, setExtra] = useState(initialDay.extra);
  const [version, setVersion] = useState(own.input?.version || 1);
  const [refusal, setRefusal] = useState(false); const [notice, setNotice] = useState('');
  const [pending, startTransition] = useTransition();
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => { container.current?.querySelector<HTMLElement>('h1')?.focus(); }, [view, refusal]);
  const budgetValue = budget ? new Intl.NumberFormat('en-IN').format(Number(budget)) : '';
  function updateBudget(value: string) {
    if (/^[\d,₹\s]*$/.test(value)) { setBudget(value.replace(/[^\d]/g, '')); setNotice(''); }
    else setNotice('Use whole rupees, without decimals.');
  }
  function submit() {
    const data = new FormData(); data.set('budget', budget); tags.forEach(tag => data.append('deal_breaker', tag)); data.set('idealDay', day); data.set('anythingElse', extra);
    setNotice(''); startTransition(async () => { const result = await submitAnswerAction(token, data); if (result.error) setNotice(result.error); else { setVersion(result.version!); setRefusal(false); setView('readback'); } });
  }
  function closeRefusal() {
    if (budget && Number(budget) >= 1000) { setRefusal(false); return; }
    startTransition(async () => { const result = await deferAnswerAction(token); if (result.error) setNotice(result.error); else { setBudget(''); setRefusal(false); setNotice('Your answer is still needed. Come back whenever you’re ready to share your own number.'); } });
  }
  function editAnswer() {
    setNotice(''); startTransition(async () => {
      const result = await editAnswerAction(token);
      if (result.error) setNotice(result.error); else { setVersion(result.version!); setView('form'); }
    });
  }
  const amountField = (id: string) => <div className="field budget-field"><label htmlFor={id}>The most you can spend in total (₹)</label><div className="budget-input"><span aria-hidden="true">₹</span><input id={id} name="budget" type="text" inputMode="numeric" pattern="[0-9,]*" required aria-describedby="budget-help budget-preview" value={budgetValue} onChange={e => updateBudget(e.target.value)} autoComplete="off" placeholder="45,000"/></div><p id="budget-help" className="helper">Your total limit. At least ₹1,000.</p><span className="sr-only" id="budget-preview" aria-live="polite">{budget ? formatINR(Number(budget)) : 'No amount entered'}</span></div>;
  return <div ref={container}><Track event="member_opened"/>
    {view === 'done' ? <section className="done-view"><p className="eyebrow">A little weight off your shoulders</p><span className="done-mark" aria-hidden="true">✓</span><h1 tabIndex={-1}>{own.privateView ? 'Your part of the plan.' : 'Done.'}</h1>
      {own.privateView ? <div className="private-plan" aria-live="polite"><p className="lede">Your share is about {formatINR(own.privateView.my_share)}. You have {formatINR(own.privateView.my_spare)} spare that only you can see.</p><p>Your confirmed limit: {formatINR(own.privateView.my_ceiling)} total.</p>
        {own.hasOptions ? <p>Your deal-breakers were respected ✓</p> : <p>Nothing fits everyone yet — we’re looking for cheaper dates or places. Your share is an estimate until an option fits.</p>}
        <ul className="plan-tags" aria-label="Your own deal-breakers">{(own.input?.deal_breakers || []).map(tag => <li key={tag}>{dealBreakers.find(d => d.tag === tag)?.label || tag}</li>)}</ul>
      </div> : <p className="lede">You’ll see the plan here when everyone’s in.</p>}
      <span className="status-chip" role="status" aria-live="polite">Your answer: Confirmed</span><button className="text-button" disabled={pending} onClick={editAnswer}>Edit my answer</button><AutoRefresh/>
    </section> :
    view === 'readback' ? <section className="readback"><p className="eyebrow">A quick check, just for you</p><h1 tabIndex={-1}>Here’s what I noted</h1><p className="readback-amount">{formatINR(Number(budget))}<span> total</span></p><div className="readback-details"><h2>Your deal-breakers</h2><p>{tags.length ? tags.map(tag => dealBreakers.find(d => d.tag === tag)?.readback || tag).join(' · ') : 'No deal-breakers selected'}</p><h2>Ideal day</h2><p className="preserve-text">{day || 'Nothing added yet.'}</p>{extra && <p className="preserve-text">Also: {extra}</p>}</div><p className="helper">Nothing is confirmed until you say so.</p><div className="button-row"><button className="button" disabled={pending} onClick={() => { setNotice(''); startTransition(async () => { const result = await confirmAnswerAction(token, version); if (result.error) setNotice(result.error); else { track('member_confirmed'); setView('done'); } }); }}>Confirm <span aria-hidden="true">✓</span></button><button className="button outline" disabled={pending} onClick={() => { setNotice(''); startTransition(async () => { const result = await editAnswerAction(token); if (result.error) setNotice(result.error); else { setVersion(result.version!); setView('form'); } }); }}>Edit</button></div></section> :
    refusal ? <section className="refusal" aria-labelledby="refusal-title"><p className="eyebrow">Your number matters, too</p><h1 tabIndex={-1} id="refusal-title">Fair to you.<br/>Not just the group.</h1><p className="lede">Nobody else will see your number — and the plan can’t be fair to you without it.</p><form onSubmit={e => { e.preventDefault(); submit(); }} className="stack">{amountField('refusal-budget')}<button className="button" disabled={pending} type="submit">Check my answer <span aria-hidden="true">↗</span></button><button className="text-button" disabled={pending} type="button" onClick={closeRefusal}>Close for now</button></form></section> :
    <><p className="eyebrow">A little about your kind of trip</p><h1 tabIndex={-1}>What works<br/><em>for you?</em></h1><p className="privacy-promise">Only Kaafila sees this. Not the organiser. Not the group.</p><p className="helper">Keep this private link if you switch browsers. Don’t share it with the group.</p><form onSubmit={e => { e.preventDefault(); submit(); }} className="stack">{amountField('budget')}
      <fieldset><legend>Your deal-breakers</legend><p className="helper">What would take the fun out of the trip?</p><div className="chip-grid">{dealBreakers.map(option => <button className="toggle-chip" type="button" key={option.tag} aria-pressed={tags.includes(option.tag)} onClick={() => setTags(tags.includes(option.tag) ? tags.filter(tag => tag !== option.tag) : [...tags, option.tag])}>{option.label}<span aria-hidden="true">{tags.includes(option.tag) ? '−' : '+'}</span></button>)}</div></fieldset>
      <div className="field"><label htmlFor="anything-else">Anything else? <span className="optional">optional</span></label><input id="anything-else" name="anythingElse" value={extra} onChange={e => setExtra(e.target.value)} autoComplete="off"/></div>
      <div className="field"><label htmlFor="ideal-day">Your ideal day</label><textarea id="ideal-day" name="idealDay" rows={3} value={day} onChange={e => setDay(e.target.value)} placeholder="A slow breakfast, the beach, a good dinner…"/></div>
      <button className="button" disabled={pending} type="submit">{pending ? 'Saving privately…' : 'Check my answer'} <span aria-hidden="true">↗</span></button>
      <button className="text-button deferral-link" type="button" disabled={pending} onClick={() => { track('deferral_shown'); setNotice(''); setRefusal(true); }}>I’m fine with whatever the group decides</button>
    </form></>}
    <p className="form-message" aria-live="polite" role="status">{notice || (pending ? 'Saving your answer privately…' : '')}</p>
  </div>;
}
