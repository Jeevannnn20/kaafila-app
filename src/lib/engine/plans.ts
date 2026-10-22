import 'server-only';
import { buildGroupProfile, type PreferenceMember } from './preferences.ts';
export interface PlanMember extends PreferenceMember { status: string; deal_breakers: string[] }
export interface Destination { id:string; name:string; tags:string[]; best_months:number[]; typical_daily_cost_inr:number; source?:string; checked_on?:string }
export interface Stay { id:string; destination_id:string; name:string; kind:string; price_per_night_inr:number; sleeps:number; rooms:number; rating:number|null; tags:string[]; source:string; checked_on:string }
export interface Band { destination_id:string; origin_city:string; mode:string; typical_inr_low:number; typical_inr_high:number; typical_hours:number; source:string; checked_on:string }
export interface PlanTrip { destination_mode:string; destination:string|null; destination_shortlist:string[]; origin_city:string; trip_length_nights:number; min_responders:number }
export interface Pricing { accommodation:number; common:number }
export interface CandidatePlan { destination_id:string; destination:string; dates:{start:string;end:string}; nights:number; stays:Stay[]; transport:Band; per_person_base_inr:number; explanation_codes:string[]; pricing:Pricing;score?:number }
export type PlanResult = {status:'fit';plans:CandidatePlan[]} | {status:'NoFit';plans:[];suggestions:string[]};
export const noFitSuggestions = ['Try a cheaper destination.', 'Try fewer nights.', 'Try different dates.', 'Try a different stay type.'];
const noFit = ():PlanResult => ({status:'NoFit',plans:[],suggestions:noFitSuggestions});
export function privateShare(pricing:Pricing, member:Pick<PlanMember,'ceiling_inr'|'room_pref'>) {
  const premium = member.room_pref==='own_room' ? pricing.accommodation : 0;
  const share = pricing.common + pricing.accommodation + premium;
  if (!Number.isSafeInteger(share) || share<0 || share>member.ceiling_inr) throw new Error('OverCeiling');
  return {share,spare:member.ceiling_inr-share,premium};
}
export function fitsBudgets(pricing:Pricing,members:PlanMember[]):boolean {
  try { members.forEach(m=>privateShare(pricing,m)); return true; } catch { return false; }
}
function capacity(stays:Stay[], people:number, own:number, requiredRooms:number) {
  const rooms=stays.reduce((v,s)=>v+Math.min(s.rooms,s.sleeps),0);
  const beds=stays.reduce((v,s)=>v+Math.min(s.sleeps,2*Math.min(s.rooms,s.sleeps)),0);
  const singles=2*rooms-beds;
  return rooms>=requiredRooms && beds-Math.max(0,own-singles)>=people;
}
// Bounded subset packing: each catalog listing is one unit, never assumed repeatable inventory.
function staySets(stays:Stay[], people:number, own:number, required:number) {
  let states=new Map<string,Stay[][]>([['0:0:0',[[]]]]);
  for(const stay of [...stays].sort((a,b)=>a.id.localeCompare(b.id))) {
    const next=new Map([...states].map(([key,sets])=>[key,[...sets]]));
    for(const sets of states.values()) for(const set of sets) {
      const candidate=[...set,stay];
      const r=candidate.reduce((v,s)=>v+Math.min(s.rooms,s.sleeps),0);
      const b=candidate.reduce((v,s)=>v+Math.min(s.sleeps,2*Math.min(s.rooms,s.sleeps)),0);
      const key=`${Math.min(required,r)}:${Math.min(people+own,b)}:${Math.min(own,2*r-b)}`;
      const choices=[...(next.get(key)||[]),candidate];
      choices.sort((a,b)=>a.reduce((v,s)=>v+s.price_per_night_inr,0)-b.reduce((v,s)=>v+s.price_per_night_inr,0)||a.map(s=>s.id).join().localeCompare(b.map(s=>s.id).join()));
      next.set(key,choices.slice(0,3));
    }
    states=next;
  }
  return [...states.values()].flat().filter(set=>set.length&&capacity(set,people,own,required));
}
export function buildPlans(trip:PlanTrip,members:PlanMember[],destinations:Destination[],stays:Stay[],bands:Band[]):PlanResult {
  const active=members.filter(m=>m.status!=='DROPPED');
  if(active.length<trip.min_responders || active.some(m=>m.status!=='CONFIRMED')) throw new Error('NotReady');
  if(!trip.trip_length_nights || !trip.origin_city) return noFit();
  const profile=buildGroupProfile(active,trip.trip_length_nights);
  if(!profile.dates.everyoneAvailable) return noFit();
  const nights=trip.trip_length_nights;
  const dateOptions=profile.dates.ranges.map(r=>({start:r.start,end:new Date(Date.parse(r.start)+nights*86400000).toISOString().slice(0,10)}));
  const forbidden=new Set(active.flatMap(m=>m.deal_breakers));
  const ranked=destinations.filter(d=>trip.destination_mode==='open'||(trip.destination_mode==='fixed'?d.name.toLowerCase()===trip.destination?.toLowerCase():trip.destination_shortlist.some(n=>n.toLowerCase()===d.name.toLowerCase())))
    .flatMap(d=>{
      const transport=bands.filter(b=>b.destination_id===d.id&&b.origin_city.toLowerCase()===trip.origin_city.toLowerCase()).sort((a,b)=>a.typical_inr_low-b.typical_inr_low||a.typical_hours-b.typical_hours||a.mode.localeCompare(b.mode))[0];
      if(!transport || (trip.destination_mode==='open' && d.typical_daily_cost_inr*nights+transport.typical_inr_low>profile.groupCeiling)) return [];
      const interest=d.tags.reduce((v,t)=>v+(profile.interestVector[t as keyof typeof profile.interestVector]||0),0);
      const season=(r:{start:string;end:string})=>{let fit=0;for(let day=Date.parse(r.start);day<Date.parse(r.end);day+=86400000)if(d.best_months.includes(new Date(day).getUTCMonth()+1))fit++;return fit/nights;};
      const dates=[...dateOptions].sort((a,b)=>season(b)-season(a)||a.start.localeCompare(b.start))[0];
      return [{d,transport,dates,interest,score:interest*4+season(dates)*2+1/(1+transport.typical_hours)}];
    }).sort((a,b)=>b.score-a.score||a.d.name.localeCompare(b.d.name)).slice(0,3);
  const candidates:{plan:CandidatePlan;score:number}[]=[];
  for(const {d,transport,dates,interest,score} of ranked) {
    const eligible=stays.filter(s=>s.destination_id===d.id&&s.price_per_night_inr>0&&s.rooms>0&&s.sleeps>0&&!s.tags.some(t=>forbidden.has(t))&&(!profile.roomPlan.ownRooms||(!s.tags.some(t=>['dorm','dorm_style'].includes(t))&&s.kind!=='hostel')));
    for(const set of staySets(eligible,active.length,profile.roomPlan.ownRooms,profile.roomPlan.totalRooms)) {
      const accommodation=Math.ceil(set.reduce((v,s)=>v+s.price_per_night_inr*nights,0)/(active.length+profile.roomPlan.ownRooms));
      const common=Math.ceil((transport.typical_inr_low+transport.typical_inr_high)/2)+Math.ceil(d.typical_daily_cost_inr*(.7+.1*profile.paceTarget))*nights;
      const pricing={accommodation,common}; if(!fitsBudgets(pricing,active))continue;
      const headroom=Math.min(...active.map(m=>(m.ceiling_inr-privateShare(pricing,m).share)/m.ceiling_inr));
      const rating=set.reduce((v,s)=>v+Number(s.rating||0),0)/set.length/5;
      const paceFit=set.some(s=>s.tags.includes(profile.paceTarget<=2?'quiet':'nightlife'))?1:0;
      const matches=d.tags.filter(t=>(profile.interestVector[t as keyof typeof profile.interestVector]||0)>0).sort();
      candidates.push({score:score+interest+rating+headroom+paceFit*.2,plan:{destination_id:d.id,destination:d.name,dates,nights,stays:set,transport,per_person_base_inr:accommodation+common,pricing,explanation_codes:['fits_all_budgets','within_dates',...(matches.length?[`matches_${matches.join('_')}`]:[])]}});
    }
  }
  candidates.sort((a,b)=>b.score-a.score||a.plan.per_person_base_inr-b.plan.per_person_base_inr||a.plan.stays.map(s=>s.id).join().localeCompare(b.plan.stays.map(s=>s.id).join()));
  const seen=new Set<string>(); const plans=candidates.filter(({plan})=>{const k=plan.stays.map(s=>s.id).sort().join();if(seen.has(k))return false;seen.add(k);return true;}).slice(0,3).map(c=>({...c.plan,score:c.score}));
  return plans.length?{status:'fit',plans}:noFit();
}
