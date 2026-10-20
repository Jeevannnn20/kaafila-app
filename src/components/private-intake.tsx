'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { submitAnswerAction, confirmAnswerAction, editAnswerAction, deferAnswerAction } from '@/app/actions';
import { dealBreakers, formatINR, splitIdealDay, validBudget } from '@/lib/shared/intake';
import { interests as interestChoices, paceLabels, roomLabels, foodLabels, validRanges } from '@/lib/shared/preferences';
import type { DateRange, Interest, RoomPreference, FoodPreference } from '@/lib/shared/preferences';
import type { memberScreen } from '@/lib/server/screens';
import { track } from '@/lib/client/analytics';
import { Track } from './analytics';
import { AutoRefresh } from './board-controls';
const titles = ['What works for you?', 'When can you go?', 'What draws you in?', 'What’s your pace?', 'How do you like to stay?', 'What works at the table?', 'What’s a deal-breaker?', 'Anything else?'];
export function PrivateIntake({ token, own }: { token: string; own: Awaited<ReturnType<typeof memberScreen>> }) {
  const [view, setView] = useState<'form' | 'readback' | 'done'>(own.status === 'CONFIRMED' ? 'done' : own.status === 'ANSWERED' && own.input?.ceiling_inr ? 'readback' : 'form');
  const [step, setStep] = useState(0);
  const [budget, setBudget] = useState(own.input?.ceiling_inr ? String(own.input.ceiling_inr) : '');
  const [dates, setDates] = useState<DateRange[]>(own.input?.available_dates?.length ? own.input.available_dates : [{ start: '', end: '' }]);
  const [selected, setSelected] = useState<Interest[]>(own.input?.interests || []);
  const [pace, setPace] = useState(own.input?.pace || 3);
  const [room, setRoom] = useState<RoomPreference>(own.input?.room_pref || 'share_ok');
  const [food, setFood] = useState<FoodPreference>(own.input?.food_pref || 'no_pref');
  const [tags, setTags] = useState<string[]>(own.input?.deal_breakers || []);
  const initialDay = splitIdealDay(own.input?.ideal_day || null);
  const [extra, setExtra] = useState([initialDay.day ? `Ideal day: ${initialDay.day}` : '', own.input?.notes ?? initialDay.extra].filter(Boolean).join('\n'));
  const [version, setVersion] = useState(own.input?.version || 1);
  const [refusal, setRefusal] = useState<0 | 1 | null>(null);
  const [notice, setNotice] = useState('');
  const [pending, startTransition] = useTransition();
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => { container.current?.querySelector<HTMLElement>('h1')?.focus(); }, [view, refusal, step]);
  const filledDates = dates.filter(r => r.start && r.end);
  const datesOK = validRanges(filledDates, own.window) && (!own.window.nights || filledDates.length > 0) && dates.every(r => (!r.start && !r.end) || (r.start && r.end));
  function updateBudget(value: string) {
    if (/^[\d,₹\s]*$/.test(value)) { setBudget(value.replace(/[^\d]/g, '')); setNotice(''); }
    else setNotice('Use whole rupees, without decimals.');
  }
  function data() {
    const form = new FormData(); form.set('budget', budget); form.set('idealDay', ''); form.set('anythingElse', extra);
    tags.forEach(tag => form.append('deal_breaker', tag)); selected.forEach(i => form.append('interest', i));
    filledDates.forEach(r => { form.append('available_start', r.start); form.append('available_end', r.end); });
    form.set('pace', String(pace)); form.set('room_pref', room); form.set('food_pref', food); return form;
  }
  function next() {
    if (step === 0 && !validBudget(Number(budget))) { setNotice('Enter a whole-rupee total of at least ₹1,000.'); return; }
    if (step === 1 && !datesOK) { setNotice('Choose complete date ranges inside the trip window, long enough for the trip.'); return; }
    setNotice(''); setStep(Math.min(7, step + 1));
  }
  function submit() {
    if (!validBudget(Number(budget))) { setStep(0); setNotice('Check your budget first.'); return; }
    if (!datesOK) { setStep(1); setNotice('Check your dates first.'); return; }
    setNotice(''); startTransition(async () => {
      const result = await submitAnswerAction(token, data());
      if (result.error) setNotice(result.error); else { setVersion(result.version!); setRefusal(null); setView('readback'); }
    });
  }
  function editAnswer() {
    setNotice(''); startTransition(async () => {
      const result = await editAnswerAction(token);
      if (result.error) setNotice(result.error); else { setVersion(result.version!); setStep(0); setView('form'); }
    });
  }
  function closeRefusal() {
    const missing = refusal === 0 ? !validBudget(Number(budget)) : !filledDates.length;
    if (!missing) { setRefusal(null); return; }
    startTransition(async () => {
      const result = await deferAnswerAction(token, data());
      if (result.error) setNotice(result.error); else { setRefusal(null); setNotice('Your answer is still needed. Come back whenever you’re ready to share your own answer.'); }
    });
  }
  const amountField = (id: string) => <div className="field budget-field"><label htmlFor={id}>The most you can spend in total (₹)</label><div className="budget-input"><span aria-hidden="true">₹</span><input id={id} name="budget" type="text" inputMode="numeric" pattern="[0-9,]*" required aria-describedby="budget-help budget-preview" value={budget ? new Intl.NumberFormat('en-IN').format(Number(budget)) : ''} onChange={e => updateBudget(e.target.value)} autoComplete="off" placeholder="45,000"/></div><p id="budget-help" className="helper">Your total limit. At least ₹1,000.</p><span className="sr-only" id="budget-preview" aria-live="polite">{budget ? formatINR(Number(budget)) : 'No amount entered'}</span></div>;
  const dateFields = <div className="stack"><p className="helper">{own.window.start && own.window.end ? `Choose within ${own.window.start} – ${own.window.end}.` : 'Add the dates when you can travel.'} {own.window.nights ? `Each range needs room for ${own.window.nights} nights, including your return date.` : ''} You can add more than one range.</p>
    {dates.map((range, i) => <fieldset key={i}><legend>Available range {i+1}</legend><div className="date-grid"><div className="field"><label htmlFor={`available-start-${i}`}>Available from {i+1}</label><input id={`available-start-${i}`} type="date" value={range.start} min={own.window.start || undefined} max={[range.end,own.window.end].filter(Boolean).sort()[0] || undefined} onChange={e => setDates(dates.map((r,j) => i===j ? { ...r, start: e.target.value } : r))}/></div><div className="field"><label htmlFor={`available-end-${i}`}>Available until {i+1}</label><input id={`available-end-${i}`} type="date" value={range.end} min={[range.start,own.window.start].filter(Boolean).sort().at(-1) || undefined} max={own.window.end || undefined} onChange={e => setDates(dates.map((r,j) => i===j ? { ...r, end: e.target.value } : r))}/></div></div>{dates.length>1 && <button type="button" className="text-button" onClick={() => setDates(dates.filter((_,j) => i!==j))}>Remove range {i+1}</button>}</fieldset>)}
    <button type="button" className="button outline" onClick={() => setDates([...dates,{start:'',end:''}])}>Add another range</button></div>;
  return <div ref={container}><Track event="member_opened"/>
    {view === 'done' ? <section className="done-view"><p className="eyebrow">A little weight off your shoulders</p><span className="done-mark" aria-hidden="true">✓</span><h1 tabIndex={-1}>{own.privateView ? 'Your part of the plan.' : 'Done.'}</h1>
      {own.privateView ? <div className="private-plan" aria-live="polite"><p className="lede">Your share is about {formatINR(own.privateView.my_share)}. You have {formatINR(own.privateView.my_spare)} spare that only you can see.</p><p>Your confirmed limit: {formatINR(own.privateView.my_ceiling)} total.</p>
        {own.hasOptions ? <p>Your deal-breakers were respected ✓</p> : <p>Nothing fits everyone yet — we’re looking for cheaper dates or places. Your share is an estimate until an option fits.</p>}
        <ul className="plan-tags" aria-label="Your own deal-breakers">{(own.input?.deal_breakers || []).map(tag => <li key={tag}>{dealBreakers.find(d => d.tag === tag)?.label || tag}</li>)}</ul></div> : <p className="lede">You’ll see the plan here when everyone’s in.</p>}
      {own.dateConflicts.length>0 && <section aria-label="Your date fit"><h2>Your dates</h2>{own.dateConflicts.map(r => <p key={`${r.start}-${r.end}`}>{r.start} – {r.end}: {r.can_attend ? 'Works for your availability.' : 'These suggested dates don’t work for you. Only you see this flag.'}</p>)}</section>}
      <span className="status-chip" role="status" aria-live="polite">Your answer: Confirmed</span><button className="text-button" disabled={pending} onClick={editAnswer}>Edit my answer</button><AutoRefresh/></section> :
    view === 'readback' ? <section className="readback"><p className="eyebrow">A quick check, just for you</p><h1 tabIndex={-1}>Here’s what I noted</h1><p className="readback-amount">{formatINR(Number(budget))}<span> total</span></p><dl className="readback-details preference-summary">
      <dt>Available dates</dt><dd>{filledDates.length ? filledDates.map((r,i) => <p key={i}>{r.start} – {r.end}</p>) : 'Not added yet.'}</dd>
      <dt>Interests</dt><dd>{selected.join(' · ') || 'No interests selected'}</dd><dt>Pace</dt><dd>{pace} of 5 · {paceLabels[pace-1]}</dd><dt>Rooms</dt><dd>{roomLabels[room]}</dd><dt>Food</dt><dd>{foodLabels[food]}</dd>
      <dt>Your deal-breakers</dt><dd>{tags.length ? tags.map(tag => dealBreakers.find(d => d.tag === tag)?.readback || tag).join(' · ') : 'No deal-breakers selected'}</dd><dt>Anything else?</dt><dd className="preserve-text">{extra || 'Nothing added yet.'}</dd></dl>
      <p className="helper">Nothing is confirmed until you say so.</p><div className="button-row"><button className="button" disabled={pending} onClick={() => { setNotice(''); startTransition(async () => { const result = await confirmAnswerAction(token,version); if (result.error) setNotice(result.error); else { track('member_confirmed'); setView('done'); } }); }}>Confirm <span aria-hidden="true">✓</span></button><button className="button outline" disabled={pending} onClick={editAnswer}>Edit</button></div></section> :
    refusal !== null ? <section className="refusal" aria-labelledby="refusal-title"><p className="eyebrow">Your answer matters, too</p><h1 tabIndex={-1} id="refusal-title">Fair to you.<br/>Not just the group.</h1><p className="lede">{refusal===0 ? 'Nobody else will see your number — and the plan can’t be fair to you without it.' : 'Nobody else will see your availability — and the plan needs dates that work for you.'}</p><div className="stack">{refusal===0 ? amountField('refusal-budget') : dateFields}<button className="button" disabled={pending} onClick={() => { if (refusal===0 ? validBudget(Number(budget)) : datesOK && filledDates.length>0) { setRefusal(null); setNotice(''); } else setNotice('Add your own answer to continue.'); }}>Continue privately</button><button className="text-button" disabled={pending} onClick={closeRefusal}>Close for now</button></div></section> : <>
      <nav aria-label="Intake progress"><ol className="progress-dots">{titles.map((title,i) => <li key={title} aria-current={step===i ? 'step' : undefined}><span className={step===i ? 'active' : i<step ? 'complete' : ''}/><span className="sr-only">{i+1}. {title}{step===i ? ' Current step' : ''}</span></li>)}</ol><p className="helper" aria-live="polite">Step {step+1} of 8</p></nav>
      <h1 tabIndex={-1}>{titles[step]}</h1><p className="privacy-promise">Only Kaafila sees this. Not the organiser. Not the group.</p>
      <form className="stack" onSubmit={e => { e.preventDefault(); if (step===7) submit(); else next(); }}>
        {step===0 && <>{amountField('budget')}<p className="helper">Keep this private link if you switch browsers. Don’t share it with the group.</p></>}
        {step===1 && dateFields}
        {step===2 && <fieldset><legend>Pick up to four interests</legend><div className="chip-grid">{interestChoices.map(interest => <button type="button" className="toggle-chip" key={interest} aria-pressed={selected.includes(interest)} disabled={selected.length===4 && !selected.includes(interest)} onClick={() => setSelected(selected.includes(interest) ? selected.filter(i => i!==interest) : [...selected,interest])}>{interest}</button>)}</div><p className="helper" role="status" aria-live="polite">{selected.length} of 4 picked</p></fieldset>}
        {step===3 && <div className="field"><label htmlFor="pace">Your pace: {pace} of 5 · {paceLabels[pace-1]}</label><input id="pace" type="range" min="1" max="5" step="1" value={pace} aria-valuetext={`${pace} of 5, ${paceLabels[pace-1]}`} onChange={e => setPace(Number(e.target.value))}/><div className="range-labels"><span>1 · Chill</span><span>5 · Packed</span></div></div>}
        {step===4 && <fieldset><legend>Room preference</legend><div className="choice-stack">{Object.entries(roomLabels).map(([value,label]) => <label className="radio-choice" key={value}><input type="radio" name="room" value={value} checked={room===value} onChange={() => setRoom(value as RoomPreference)}/>{label}</label>)}</div></fieldset>}
        {step===5 && <fieldset><legend>Food preference</legend><div className="choice-stack">{Object.entries(foodLabels).map(([value,label]) => <label className="radio-choice" key={value}><input type="radio" name="food" value={value} checked={food===value} onChange={() => setFood(value as FoodPreference)}/>{label}</label>)}</div></fieldset>}
        {step===6 && <fieldset><legend>Your deal-breakers</legend><div className="chip-grid">{dealBreakers.map(option => <button className="toggle-chip" type="button" key={option.tag} aria-pressed={tags.includes(option.tag)} onClick={() => setTags(tags.includes(option.tag) ? tags.filter(t => t!==option.tag) : [...tags,option.tag])}>{option.label}<span aria-hidden="true">{tags.includes(option.tag) ? '−' : '+'}</span></button>)}</div></fieldset>}
        {step===7 && <><div className="field"><label htmlFor="anything-else">Anything else? <span className="optional">optional</span></label><textarea id="anything-else" value={extra} onChange={e => setExtra(e.target.value)} rows={4} placeholder="Your ideal day, or anything else we should know…"/></div></>}
        <div className="button-row">{step>0 && <button className="button outline" type="button" disabled={pending} onClick={() => { setNotice(''); setStep(step-1); }}>Back</button>}<button className="button" type="submit" disabled={pending}>{step===7 ? (pending ? 'Saving privately…' : 'Check my answer') : 'Next'}</button></div>
        {(step===0 || step===1) && <button className="text-button deferral-link" type="button" disabled={pending} onClick={() => { track('deferral_shown'); setNotice(''); setRefusal(step as 0 | 1); }}>{step===0 ? 'I’m fine with whatever the group decides' : 'I’m flexible on dates'}</button>}
      </form></>}
    <p className="form-message" aria-live="polite" role="status">{notice || (pending ? 'Saving your answer privately…' : '')}</p>
  </div>;
}
