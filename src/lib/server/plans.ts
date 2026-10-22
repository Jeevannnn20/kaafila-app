import 'server-only';
import { createHmac } from 'node:crypto';
import { createServerClient } from './supabase.ts';
import { buildPlans, type PlanTrip, type PlanMember, type Destination, type Stay, type Band } from '../engine/plans.ts';
import { buildGroupProfile } from '../engine/preferences.ts';
import { datePairs } from '../shared/preferences.ts';
import type { PriceProvenance } from '../shared/prices.ts';
import { composeItinerary, type Itinerary } from '../ai/itinerary.ts';
export interface PlanSummary { destination:string; dates:{start:string;end:string}; nights:number; stays:Pick<Stay,'id'|'name'|'kind'|'source'|'checked_on'>[];transport:Band;itinerary:Itinerary;composer_source:'gemini'|'template';price_provenance?:PriceProvenance[] }
export interface SharedPlan { id:string; per_person_base_inr:number;explanation_codes:string[];summary:PlanSummary;ruled_out?:boolean;reactions?:Record<'👍'|'🤔',number> }
export interface PrivatePlan extends SharedPlan {own:{share:number;spare:number;premium:number}}
export interface PlanScreen {name:string;status:string;confirmed:number;total:number;previously_published:boolean;no_fit:boolean;finding_options?:boolean;ranked_count?:number;plans:SharedPlan[]}
export async function planCommand<T>(action:string,args:Record<string,unknown>):Promise<T> {
 const {data,error}=await createServerClient().rpc('kaafila_plan_command',{p_action:action,p_args:args});
 if(error)throw new Error(['NotReady','StalePlan','NotFound'].includes(error.message)?error.message:'Plan operation failed');
 return data as T;
}
interface Snapshot {trip:PlanTrip&{plan_inputs_hash:string|null;plan_revision:string|null;excluded_destination_ids?:string[];excluded_stay_ids?:string[]};revision:string;members:(Omit<PlanMember,'available_dates'>&{available_dates:string[]})[];destinations:Destination[];stays:Stay[];bands:Band[];pois:{id:string;destination_id:string;name:string;category:string;tags:string[]}[]}
export async function generatePlans(tripID:string) {
 const snapshot=await planCommand<Snapshot>('snapshot',{trip_id:tripID});
 const hash=createHmac('sha256',process.env.SUPABASE_SERVICE_ROLE_KEY!).update(JSON.stringify({version:'M3.1',revision:snapshot.revision})).digest('hex');
 if(snapshot.trip.plan_inputs_hash===hash&&snapshot.trip.plan_revision===snapshot.revision)return {cached:true};
 const members=snapshot.members.map(m=>({...m,available_dates:datePairs(m.available_dates||[])}));
 const result=buildPlans(snapshot.trip,members,snapshot.destinations.filter(d=>!snapshot.trip.excluded_destination_ids?.includes(d.id)),snapshot.stays.filter(s=>!snapshot.trip.excluded_stay_ids?.includes(s.id)),snapshot.bands);
 const composers=new Map<string,ReturnType<typeof composeItinerary>>();
 const plans=await Promise.all(result.plans.map(async plan=>{
  const profile=buildGroupProfile(members,snapshot.trip.trip_length_nights);
  const key=`${plan.destination_id}:${plan.dates.start}`;
  if(!composers.has(key))composers.set(key,composeItinerary({destination:plan.destination,dates:plan.dates,nights:plan.nights,paceTarget:profile.paceTarget,interests:Object.entries(profile.interestVector).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).map(([i])=>i),foodConstraints:profile.foodConstraints,pois:snapshot.pois.filter(p=>p.destination_id===plan.destination_id).map(({id,name,category,tags})=>({id,name,category,tags}))}));
  const composition=await composers.get(key)!;
  const summary:PlanSummary={destination:plan.destination,dates:plan.dates,nights:plan.nights,stays:plan.stays.map(({id,name,kind,source,checked_on})=>({id,name,kind,source,checked_on})),transport:plan.transport,itinerary:composition.itinerary,composer_source:composition.source,price_provenance:[...plan.stays.map(({source,checked_on})=>({source,checked_on})),{source:plan.transport.source,checked_on:plan.transport.checked_on},...snapshot.destinations.filter(d=>d.id===plan.destination_id&&d.source&&d.checked_on).map(d=>({source:d.source!,checked_on:d.checked_on!}))]};
  const items=[...plan.stays.map(s=>({day:0,slot:'stay',kind:'stay',ref_id:s.id,est_cost_inr:s.price_per_night_inr*plan.nights,text:s.name})),{day:0,slot:'transport',kind:'transport',ref_id:null,est_cost_inr:Math.ceil((plan.transport.typical_inr_low+plan.transport.typical_inr_high)/2),text:plan.transport.mode},...composition.itinerary.days.flatMap(d=>d.slots.map(s=>({day:d.day,slot:s.slot,kind:s.kind==='poi'?'poi':'note',ref_id:s.poi_id,est_cost_inr:s.est_cost_per_person_inr,text:s.text})))];
  return {score:plan.score,destination_id:plan.destination_id,per_person_base_inr:plan.per_person_base_inr,explanation_codes:plan.explanation_codes,pricing:plan.pricing,summary,items};
 }));
 return planCommand<{cached:boolean}>('save',{trip_id:tripID,revision:snapshot.revision,inputs_hash:hash,plans});
}
