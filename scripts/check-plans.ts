import assert from 'node:assert/strict';
import {createTrip,submitPrivate,confirmPrivate} from '../src/lib/server/data.ts';
import {createServerClient} from '../src/lib/server/supabase.ts';
import {generatePlans,planCommand,type PlanScreen,type PrivatePlan} from '../src/lib/server/plans.ts';
const client=createServerClient();let id:string|undefined;
try {
 const t=await createTrip({name:'[test] M3 deterministic plans',destination:'Goa',memberNames:['Synthetic One','Synthetic Two','Synthetic Three','Synthetic Four'],origin_city:'Delhi',date_window_start:'2026-12-01',date_window_end:'2026-12-20',trip_length_nights:3,destination_mode:'fixed'});id=t.trip_id;
 const {data:members,error}=await client.from('members').select('member_token').eq('trip_id',id).order('created_at').order('id');if(error||!members)throw new Error('Test members unavailable');
 const ceilings=[45123,55678,63210,74999];
 for(const [i,m] of members.entries()){await submitPrivate(m.member_token,{ceiling_inr:ceilings[i],deal_breakers:['dorm'],ideal_day:null,available_dates:[{start:'2026-12-04',end:'2026-12-12'}],interests:['food','beach'],pace:3,room_pref:i===0?'own_room':'share_ok',food_pref:'no_pref'});await confirmPrivate(m.member_token);}
 const start=Date.now();await generatePlans(id);const elapsed=Date.now()-start;assert(elapsed<20000);
 const shared=await planCommand<PlanScreen>('shared',{invite_code:t.invite_link.split('/').pop()});assert(shared.plans.length>=2&&shared.plans.length<=3);for(const ceiling of ceilings)assert(!JSON.stringify(shared).includes(String(ceiling)));assert(!JSON.stringify(shared).includes('pricing'));
 for(const [i,m] of members.entries()) {const own=await planCommand<{plans:PrivatePlan[]}>('private',{member_token:m.member_token});for(const p of own.plans){assert(p.own.share<=ceilings[i]);assert.equal(p.own.spare,ceilings[i]-p.own.share);assert.equal(p.own.premium>0,i===0);assert.equal(p.summary.itinerary.days.length,4);}}
 assert((await generatePlans(id)).cached);
 console.log(`M3 live DB: ${shared.plans.length} Goa plans, four-day itineraries, ${elapsed}ms; private shares and idempotency OK. Composer: ${[...new Set(shared.plans.map(p=>p.summary.composer_source))].join(', ')}.`);
}finally{if(id){const{error}=await client.from('trips').delete().eq('id',id);if(error)throw new Error('M3 test cleanup failed');console.log('M3 synthetic trip cleaned up.');}}
