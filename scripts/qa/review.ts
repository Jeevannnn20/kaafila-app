import assert from 'node:assert/strict';
import {chromium,type Page} from 'playwright';
import {createTrip,submitPrivate,confirmPrivate} from '../../src/lib/server/data.ts';
import {createServerClient} from '../../src/lib/server/supabase.ts';
import {generatePlans,planCommand,type PlanScreen} from '../../src/lib/server/plans.ts';
const db=createServerClient(),base=process.env.BASE_URL||'http://localhost:3001';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const ids:string[]=[],ceilings=[45123,55678,63210,74999],secret='PRIVATE M4 REASON — never share this';
async function fixture(label:string){
 const trip=await createTrip({name:`[test] M4 ${label}`,destination:'Goa',memberNames:['Synthetic One','Synthetic Two','Synthetic Three','Synthetic Four'],origin_city:'Delhi',date_window_start:'2026-12-01',date_window_end:'2026-12-20',trip_length_nights:3,destination_mode:'fixed'});ids.push(trip.trip_id);
 const{data:members,error}=await db.from('members').select('member_token').eq('trip_id',trip.trip_id).order('id');if(error||!members)throw Error('QA members unavailable');
 for(const [i,m] of members.entries()){await submitPrivate(m.member_token,{ceiling_inr:ceilings[i],deal_breakers:['dorm'],ideal_day:null,available_dates:[{start:'2026-12-04',end:'2026-12-12'}],interests:['food','beach'],pace:3,room_pref:i===0?'own_room':'share_ok',food_pref:'no_pref'});await confirmPrivate(m.member_token);}
 await generatePlans(trip.trip_id);return {...trip,members,code:trip.invite_link.split('/').pop()!,organiser:trip.organiser_link.split('/').pop()!};
}
async function page(){return browser.newPage({viewport:{width:390,height:844}});}
async function noLeaks(p:Page){
 const html=await p.content();for(const value of [secret,'reason_code','reason_text','"ranks"','memberId','headroom','"score"',...ceilings.flatMap(n=>[String(n),new Intl.NumberFormat('en-IN').format(n)])])assert(!html.includes(value),`Shared leak: ${value}`);
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}
try{
 const t=await fixture('phone ranking to lock'),group=await page(),org=await page();
 await group.goto(`${base}/g/${t.code}`);await group.getByText('0 of 4 have ranked the plans',{exact:true}).waitFor();assert.equal(await group.locator('.option-card').count(),3);
 await org.goto(`${base}/o/${t.organiser}`);assert(await org.getByRole('button',{name:'Lock now',exact:true}).isDisabled());
 await group.getByRole('button',{name:'👍 reaction',exact:true}).first().click();await group.waitForFunction(()=>document.querySelector('button[aria-label="👍 reaction"]')?.textContent?.includes('1'));
 for(const [i,m] of t.members.entries()){
  const own=await page();await own.goto(`${base}/m/${m.member_token}`);await own.getByRole('heading',{name:'Rank these plans',exact:true}).waitFor();
  for(const n of [1,2,3])await own.getByRole('button',{name:`Rank option ${n}`,exact:true}).click();
  if(i===0){await own.getByRole('button',{name:'Rule out option 1 privately',exact:true}).click();await own.getByLabel('Private reason for option 1',{exact:true}).selectOption('other');await own.getByLabel('Private detail for option 1',{exact:true}).fill(secret);}
  await own.getByRole('button',{name:'Save private ranking',exact:true}).click();
  if(i<3){await own.getByText('Saved privately.',{exact:true}).waitFor();await group.reload();await group.getByText(`${i+1} of 4 have ranked the plans`,{exact:true}).waitFor();await group.getByText('This plan was ruled out',{exact:true}).waitFor();await noLeaks(group);await org.reload();await noLeaks(org);assert(await org.getByRole('button',{name:'Lock now',exact:true}).isDisabled());}
  else{await own.getByRole('heading',{name:'Plan locked',exact:true}).waitFor();assert.equal(await own.locator('.private-plan').count(),1);const values=[...(await own.locator('.private-plan').innerText()).matchAll(/₹([\d,]+)/g)].map(v=>Number(v[1].replaceAll(',','')));assert.equal(values[0]+values[1],ceilings[i]);assert(await own.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
  await own.close();
 }
 await group.reload();await group.getByText(/^Locked: Goa,/).waitFor();assert.equal(await group.locator('.option-card').count(),1);assert.equal(await group.locator('details[open]').count(),1);await noLeaks(group);
 const state=await planCommand<PlanScreen>('shared',{invite_code:t.code});assert.equal(state.status,'LOCKED');assert.equal(state.plans[0].ruled_out,false);assert.equal(state.ranked_count,4);
 await org.reload();await org.getByRole('heading',{name:'Plan locked',exact:true}).waitFor();await org.getByText('Collect shares (coming next)',{exact:true}).waitFor();await noLeaks(org);
 await group.screenshot({path:'/tmp/kaafila-m4-locked-group.png',fullPage:true});await org.screenshot({path:'/tmp/kaafila-m4-locked-organiser.png',fullPage:true});
 // A fresh trip vetoes every option in one private submission. Fixed Goa has no allowed
 // destination left, so regeneration must return NoFit without resurrecting rejected stays.
 const all=await fixture('all vetoes regenerate'),own=await page();await own.goto(`${base}/m/${all.members[0].member_token}`);
 for(const n of [1,2,3]){await own.getByRole('button',{name:`Rank option ${n}`,exact:true}).click();await own.getByRole('button',{name:`Rule out option ${n} privately`,exact:true}).click();}
 await own.getByRole('button',{name:'Save private ranking',exact:true}).click();await own.getByText('Finding new options.',{exact:true}).waitFor();
 await group.goto(`${base}/g/${all.code}`);await group.getByText('Finding new options',{exact:true}).waitFor();assert.equal(await group.locator('.option-card').count(),0);await noLeaks(group);
 const {data:excluded,error}=await db.from('trips').select('excluded_destination_ids,excluded_stay_ids,plan_no_fit').eq('id',all.trip_id).single();if(error)throw Error('Exclusion verification failed');assert(excluded.excluded_destination_ids.length>0);assert(excluded.excluded_stay_ids.length>0);assert(excluded.plan_no_fit);
 console.log('M4 phone smoke OK: READY → private rankings/veto → LOCKED; aggregate reactions/counts; locked itinerary and private shares; no shared leaks; all-vetoed M3 regeneration and exclusions.');
}finally{await browser.close();for(const id of ids){const{error}=await db.from('trips').delete().eq('id',id);if(error)throw Error('M4 QA cleanup failed');}console.log('M4 synthetic trips cleaned up.');}
