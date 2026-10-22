import {describe,it,expect} from 'vitest';
import fc from 'fast-check';
import {buildPlans,privateShare,type PlanMember,type Stay} from '../../src/lib/engine/plans';
import {composeItinerary,composerRequest,templateItinerary,validateItinerary,type ComposerInput} from '../../src/lib/ai/itinerary';
const dates=[{start:'2026-12-04',end:'2026-12-15'}];
const member=(ceiling=50000,own=false):PlanMember=>({status:'CONFIRMED',ceiling_inr:ceiling,available_dates:dates,interests:['beach','food'],pace:3,room_pref:own?'own_room':'share_ok',food_pref:'no_pref',deal_breakers:['dorm']});
const trip={destination_mode:'fixed',destination:'Goa',destination_shortlist:[],origin_city:'Delhi',trip_length_nights:3,min_responders:3};
const destination={id:'11111111-1111-4111-8111-111111111111',name:'Goa',tags:['beach','food'],best_months:[12],typical_daily_cost_inr:3000};
const stay=(i:number):Stay=>({id:`s${i}`,destination_id:destination.id,name:`Stay ${i}`,kind:'villa',price_per_night_inr:3000+i*500,sleeps:6,rooms:3,rating:4,tags:['beach'],source:'sample',checked_on:'2026-10-21'});
const band={destination_id:destination.id,origin_city:'Delhi',mode:'flight',typical_inr_low:3500,typical_inr_high:9000,typical_hours:4,source:'curated',checked_on:'2026-10-21'};
const run=(members:PlanMember[],stays=[stay(1),stay(2),stay(3)])=>buildPlans(trip,members,[destination],stays,[band]);
describe('deterministic plans',()=>{
 it('never exceeds any actual ceiling across randomized group budgets and room choices',()=>{
  fc.assert(fc.property(fc.array(fc.record({ceiling:fc.integer({min:1000,max:100000}),own:fc.boolean()}),{minLength:3,maxLength:8}),rows=>{
   const members=rows.map(r=>member(r.ceiling,r.own));const result=run(members,Array.from({length:8},(_,i)=>stay(i)));
   for(const plan of result.plans)for(const m of members)expect(privateShare(plan.pricing,m).share).toBeLessThanOrEqual(m.ceiling_inr);
  }),{numRuns:250});
 });
 it('charges own-room premiums only to people who request them',()=>{
  const members=[member(50000,true),member(),member(),member()];const result=run(members);expect(result.plans).toHaveLength(3);
  for(const p of result.plans){expect(privateShare(p.pricing,members[0]).premium).toBe(p.pricing.accommodation);expect(privateShare(p.pricing,members[1]).premium).toBe(0);expect(privateShare(p.pricing,members[0]).share-privateShare(p.pricing,members[1]).share).toBe(p.pricing.accommodation);}
 });
 it('NoFit is safe for insufficient ceilings, no dates, missing transport and excluded stays',()=>{
  expect(run([member(1000),member(),member()]).status).toBe('NoFit');
  const members=[member(),member(),{...member(),available_dates:[{start:'2027-01-01',end:'2027-01-10'}]}];expect(run(members).status).toBe('NoFit');
  expect(run([member(),member(),member()],[{...stay(1),tags:['dorm']}]).status).toBe('NoFit');
  expect(buildPlans(trip,[member(),member(),member()],[destination],[stay(1)],[]).status).toBe('NoFit');
  expect(()=>privateShare({accommodation:1000,common:1000},member(1000))).toThrow('OverCeiling');
 });
 it('requires confirmation, handles fixed/shortlist/open, and returns no personal fields',()=>{
  const members=[member(),member(),member()];expect(()=>run([...members,{...member(),status:'ANSWERED'}])).toThrow('NotReady');
  for(const mode of ['fixed','shortlist','open']){const result=buildPlans({...trip,destination_mode:mode,destination_shortlist:['Goa']},members,[destination],[stay(1)],[band]);expect(result.status).toBe('fit');expect(JSON.stringify(result)).not.toMatch(/ceiling|member_token|display_name|food_pref|room_pref/);}
 });
 it('uses actual pace-adjusted costs for fixed destinations rather than the open-mode screening floor',()=>{
  const members=[member(9500),member(9500),member(9500) ].map(m=>({...m,pace:1}));
  const result=buildPlans(trip,members,[destination],[{...stay(1),price_per_night_inr:100}],[{...band,typical_inr_low:1000,typical_inr_high:1000}]);expect(result.status).toBe('fit');
 });
 it('ranks open destinations by interests, season and travel time, with a deterministic top three',()=>{
  const ds=Array.from({length:4},(_,i)=>({...destination,id:`d${i}`,name:`Place ${i}`,tags:i===3?['food','beach']:['culture'],best_months:i===3?[12]:[5]}));
  const result=buildPlans({...trip,destination_mode:'open'},[member(),member(),member()],ds,ds.map((d,i)=>({...stay(i),destination_id:d.id})),ds.map(d=>({...band,destination_id:d.id})));expect(result.plans[0].destination).toBe('Place 3');expect(result.plans.length).toBeLessThanOrEqual(3);
 });
 it('does not invent repeatable rooms or mix own rooms with dorms',()=>{
  expect(run([member(50000,true),member(),member(),member()],[{...stay(1),rooms:1,sleeps:8}]).status).toBe('NoFit');
  expect(run([member(50000,true),member(),member(),member()],[{...stay(1),kind:'hostel',tags:[]}]).status).toBe('NoFit');
 });
});
const input:ComposerInput={destination:'Goa',dates:dates[0],nights:3,paceTarget:3,interests:['food'],foodConstraints:['veg'],pois:[{id:destination.id,name:'Sample Food POI',category:'food',tags:['food']}]};
describe('grounded composer',()=>{
 it('includes the honest-advice rule in the serialized composer prompt',()=>{
  expect(JSON.stringify(composerRequest(input))).toContain("prefer free or low-cost options; if a paid add-on isn't clearly worth it for this group, say so and suggest the free alternative; never upsell");
 });
 it('allowlists the serialized request, stripping names, ceilings and arbitrary nested data',()=>{
  const request=JSON.stringify(composerRequest({...input,display_name:'Secret Traveller',ceiling_inr:45123,pois:[{...input.pois[0],reviewer:'Hidden'}]} as unknown as ComposerInput));
  expect(request).not.toMatch(/Secret Traveller|45123|ceiling_inr|display_name|Hidden/);
 });
 it('accepts longer trips allowed by the existing trip schema',async()=>{
  const result=await composeItinerary({...input,nights:61,dates:{start:'2026-12-04',end:'2027-02-03'}},{key:''});expect(result.itinerary.days).toHaveLength(62);
 });
 it('fallback only references retrieved POIs and labels missing data',async()=>{
  const result=await composeItinerary(input,{key:''});expect(result.source).toBe('template');validateItinerary(result.itinerary,input);expect(JSON.stringify(result)).toContain('limited data — explore locally');
 });
 it('rejects hallucinated POIs and texts, retries once then falls back',async()=>{
  const invalid=templateItinerary(input);invalid.days[0].slots[1].poi_id='22222222-2222-4222-8222-222222222222';expect(()=>validateItinerary(invalid,input)).toThrow();
  let calls=0;const fetcher:typeof fetch=async()=>{calls++;return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(invalid)}]}}]});};
  const result=await composeItinerary(input,{key:'test',fetch:fetcher});expect(calls).toBe(2);expect(result.source).toBe('template');
  const wrong=templateItinerary(input);wrong.days[0].slots[1].text='Visit invented palace.';expect(()=>validateItinerary(wrong,input)).toThrow();
 });
 it('accepts valid grounded JSON and stops after one successful call',async()=>{
  const result=await composeItinerary(input,{key:'test',fetch:async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify(templateItinerary(input))}]}}]})});expect(result.source).toBe('gemini');
 });
});
