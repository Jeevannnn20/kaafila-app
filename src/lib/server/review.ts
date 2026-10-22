import 'server-only';
import {createServerClient} from './supabase.ts';
import {generatePlans} from './plans.ts';
import {decideLock,type LockInput} from '../engine/lock.ts';
export interface PrivateVeto {plan_id:string;reason_code:'too_expensive'|'dates'|'not_my_kind'|'other';reason_text?:string|null}
export interface OwnReview {submitted:boolean;ranks:string[];vetoes:PrivateVeto[]}
export interface OrganiserReview {ranked_count:number;can_lock_now:boolean}
export async function reviewCommand<T>(action:string,args:Record<string,unknown>):Promise<T> {
 const{data,error}=await createServerClient().rpc('kaafila_review_command',{p_action:action,p_args:args});
 if(error)throw Error(['NotFound','NotReady','StaleReview','TooEarly','InvalidRanking','InvalidVeto'].includes(error.message)?error.message:'Review operation failed');
 return data as T;
}
interface ReviewSnapshot extends Omit<LockInput,'now'> {status:string;version:number;revision:string}
export async function advanceReview(tripID:string,organiserToken?:string) {
 for(let attempt=0;attempt<2;attempt++){
  const snapshot=await reviewCommand<ReviewSnapshot>('snapshot',{trip_id:tripID});
  if(snapshot.status==='LOCKED')return {status:'LOCKED'};
  const decision=decideLock({...snapshot,now:Date.now(),organiserRequested:Boolean(organiserToken)});
  if(decision.status==='waiting')return {status:'WAITING'};
  try{
   const applied=await reviewCommand<{status:string}>('apply',{trip_id:tripID,version:snapshot.version,revision:snapshot.revision,mode:decision.status, winner_id:decision.status==='lock'?decision.winnerId:undefined,organiser_token:organiserToken});
   if(applied.status==='REGENERATE')await generatePlans(tripID);
   return applied;
  }catch(error){if(error instanceof Error&&error.message==='StaleReview'&&attempt===0)continue;throw error;}
 }
 throw Error('StaleReview');
}
export async function submitReview(token:string,ranks:string[],vetoes:PrivateVeto[]) {
 if(!Array.isArray(ranks)||!ranks.length||ranks.length>3||ranks.some(id=>!/^[-a-f0-9]{36}$/i.test(id))||!Array.isArray(vetoes)||vetoes.length>3||vetoes.some(v=>!ranks.includes(v.plan_id)||!['too_expensive','dates','not_my_kind','other'].includes(v.reason_code)||(v.reason_text!=null&&(typeof v.reason_text!=='string'||v.reason_text.length>1000))||(v.reason_code==='other'&&!v.reason_text?.trim())))throw Error('InvalidRanking');
 const{trip_id}=await reviewCommand<{trip_id:string}>('submit',{member_token:token,ranks,vetoes});
 return advanceReview(trip_id);
}
