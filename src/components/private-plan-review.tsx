'use client';
import {useState,useTransition} from 'react';
import {submitPlanReviewAction} from '@/app/actions';
import type {PrivatePlan} from '@/lib/server/plans';
import type {OwnReview,PrivateVeto} from '@/lib/server/review';
import {PlanCard} from './plan-card';
export function PrivatePlanReview({token,plans,own}:{token:string;plans:PrivatePlan[];own:OwnReview|null}) {
 const [ranks,setRanks]=useState<string[]>(own?.ranks||[]),[vetoes,setVetoes]=useState<PrivateVeto[]>(own?.vetoes||[]);
 const [pending,startTransition]=useTransition(),[message,setMessage]=useState('');
 function rank(id:string){setMessage('');setRanks(ranks.includes(id)?ranks.filter(p=>p!==id):[...ranks,id]);}
 function veto(id:string){setMessage('');setVetoes(vetoes.some(v=>v.plan_id===id)?vetoes.filter(v=>v.plan_id!==id):[...vetoes,{plan_id:id,reason_code:'too_expensive',reason_text:''}]);}
 const incomplete=ranks.length!==plans.length||vetoes.some(v=>v.reason_code==='other'&&!v.reason_text?.trim());
 return <section aria-label="Private plan review"><h2>Rank these plans</h2><p>Tap options in order: {plans.map((_,i)=>i+1).join(', ')}. Tap again to remove a rank. Rank every option; ruled-out plans won’t be chosen.</p><p className="helper">Your order and any reason stay private. The group sees only how many people have ranked.</p>
 <div className="option-list">{plans.map((plan,i)=>{const ownVeto=vetoes.find(v=>v.plan_id===plan.id);const chosen=ranks.indexOf(plan.id);return <div key={plan.id}>
 <button className="button outline" type="button" disabled={pending} aria-pressed={chosen>=0} aria-label={`Rank option ${i+1}`} onClick={()=>rank(plan.id)}>{chosen>=0?`Your rank: ${chosen+1}`:`Rank option ${i+1} next`}</button>
 <PlanCard plan={plan} own={plan.own}/>
 <button className="text-button" type="button" disabled={pending} aria-pressed={Boolean(ownVeto)} onClick={()=>veto(plan.id)}>{ownVeto?`Remove private veto for option ${i+1}`:`Rule out option ${i+1} privately`}</button>
 {ownVeto&&<div className="stack private-veto"><div className="field"><label htmlFor={`reason-${plan.id}`}>Private reason for option {i+1}</label><select disabled={pending} id={`reason-${plan.id}`} value={ownVeto.reason_code} onChange={e=>setVetoes(vetoes.map(v=>v.plan_id===plan.id?{...v,reason_code:e.target.value as PrivateVeto['reason_code'],reason_text:''}:v))}><option value="too_expensive">Too expensive for me</option><option value="dates">Dates don’t work</option><option value="not_my_kind">Not my kind of trip</option><option value="other">Other</option></select></div>{ownVeto.reason_code==='other'&&<div className="field"><label htmlFor={`reason-text-${plan.id}`}>Private detail for option {i+1}</label><textarea disabled={pending} id={`reason-text-${plan.id}`} maxLength={1000} required value={ownVeto.reason_text||''} onChange={e=>setVetoes(vetoes.map(v=>v.plan_id===plan.id?{...v,reason_text:e.target.value}:v))}/></div>}<p className="helper">Only you can read this reason, including after saving.</p></div>}
 </div>;})}</div>
 <button className="button" type="button" disabled={pending||incomplete} onClick={()=>{setMessage('');startTransition(async()=>{const result=await submitPlanReviewAction(token,ranks,vetoes);setMessage(result.error||'Saved privately.');});}}>{pending?'Saving privately…':'Save private ranking'}</button>
 <p role="status" aria-live="polite">{message||(own?.submitted?'Your ranking is saved privately.':'')}</p></section>;
}
