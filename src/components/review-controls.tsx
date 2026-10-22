'use client';
import {useState,useTransition} from 'react';
import {reactToPlanAction,lockNowAction} from '@/app/actions';
export function PlanReactions({code,planID,counts,disabled=false}:{code:string;planID:string;counts:Record<'👍'|'🤔',number>;disabled?:boolean}){
 const [pending,startTransition]=useTransition(),[error,setError]=useState(''),[clicked,setClicked]=useState<string[]>([]);
 return <div><div className="button-row" aria-label="Group reactions">{(['👍','🤔'] as const).map(kind=><button key={kind} type="button" className="button outline compact" aria-label={`${kind} reaction`} disabled={disabled||pending||clicked.includes(kind)} onClick={()=>startTransition(async()=>{const result=await reactToPlanAction(code,planID,kind);setError(result.error||'');if(!result.error)setClicked([...clicked,kind]);})}>{kind} <span aria-live="polite">{counts[kind]}</span></button>)}</div><p role="status" aria-live="polite">{error}</p></div>;
}
export function LockNowButton({token,enabled}:{token:string;enabled:boolean}){
 const [pending,startTransition]=useTransition(),[error,setError]=useState('');
 return <div><button className="button" disabled={!enabled||pending} onClick={()=>startTransition(async()=>{const result=await lockNowAction(token);setError(result.error||'');})}>{pending?'Locking…':'Lock now'}</button><p className="helper" role="status" aria-live="polite">{error||(!enabled?'Available 24 hours after the current plans are ready.':'Unranked travellers count equally for every plan.')}</p></div>;
}
