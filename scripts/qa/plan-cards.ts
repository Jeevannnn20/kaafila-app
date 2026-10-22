import assert from 'node:assert/strict';
import {chromium,type Page} from 'playwright';
import {createTrip,submitPrivate,confirmPrivate} from '../../src/lib/server/data.ts';
import {createServerClient} from '../../src/lib/server/supabase.ts';
import {generatePlans} from '../../src/lib/server/plans.ts';
const client=createServerClient(),base=process.env.BASE_URL||'http://localhost:3001';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
let tripID:string|undefined;
const ceilings=[45123,55678,63210,74999];
async function checkCards(page:Page,privateView=false){
 const cards=page.locator('.option-card');assert.equal(await cards.count(),3);
 assert.equal(await page.locator('details[open]').count(),0);
 for(const card of await cards.all()){
  const order=await card.evaluate(el=>[...el.children].map(c=>c.classList.contains('plan-confidence')?'range':c.classList.contains('option-price')?'price':c.tagName==='H2'?'destination':c.tagName==='UL'?'stay':c.classList.contains('plan-transport')?'transport':c.tagName==='DETAILS'?'itinerary':''));
  assert(order.indexOf('range')<order.indexOf('price'));assert(order.indexOf('price')<order.indexOf('destination'));assert(order.indexOf('destination')<order.indexOf('stay'));assert(order.indexOf('stay')<order.indexOf('transport'));assert(order.indexOf('transport')<order.indexOf('itinerary'));
  assert.equal(await card.locator('summary').innerText(),'See day by day');
  const labels=await card.locator('.price-provenance').allTextContents();assert(labels.length>=3);
  for(const label of labels)assert(/^indicative · checked \d{4}-\d{2}-\d{2} · (curated|sample|mindcase|places)( \/ (curated|sample|mindcase|places))*$/.test(label),label);
  assert((await card.locator('.option-price').evaluate(el=>el.nextElementSibling?.className))?.includes('price-provenance'));
  assert((await card.locator('.plan-transport').evaluate(el=>el.nextElementSibling?.className))?.includes('price-provenance'));
  assert.equal(await card.locator('.private-plan').count(),privateView?1:0);
 }
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await cards.first().locator('summary').click();assert.equal(await cards.first().getByRole('heading',{name:/^Day /}).count(),4);await cards.first().locator('summary').click();
}
try{
 const trip=await createTrip({name:'[test] M3 honest advice and prices',destination:'Goa',memberNames:['Synthetic One','Synthetic Two','Synthetic Three','Synthetic Four'],origin_city:'Delhi',date_window_start:'2026-12-01',date_window_end:'2026-12-20',trip_length_nights:3,destination_mode:'fixed'});tripID=trip.trip_id;
 const{data:members,error}=await client.from('members').select('member_token').eq('trip_id',tripID).order('id');if(error||!members)throw Error('QA members unavailable');
 for(const [i,m] of members.entries()){await submitPrivate(m.member_token,{ceiling_inr:ceilings[i],deal_breakers:['dorm'],ideal_day:null,available_dates:[{start:'2026-12-04',end:'2026-12-12'}],interests:['beach','food'],pace:3,room_pref:i===0?'own_room':'share_ok',food_pref:'no_pref'});await confirmPrivate(m.member_token);}
 await generatePlans(tripID);
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.goto(`${base}/g/${trip.invite_link.split('/').pop()}`);await page.locator('.option-card').first().waitFor();await checkCards(page);
 const groupHTML=await page.content();for(const amount of ceilings)for(const value of [String(amount),new Intl.NumberFormat('en-IN').format(amount)])assert(!groupHTML.includes(value));
 await page.screenshot({path:'/tmp/kaafila-m3-followup-group.png',fullPage:true});
 const org=await browser.newPage();await org.goto(`${base}/o/${trip.organiser_link.split('/').pop()}`);const orgHTML=await org.content();for(const amount of ceilings)for(const value of [String(amount),new Intl.NumberFormat('en-IN').format(amount)])assert(!orgHTML.includes(value));await org.close();
 for(const [i,m] of members.entries()){
  await page.goto(`${base}/m/${m.member_token}`);await page.locator('.option-card').first().waitFor();await checkCards(page,true);
  for(const line of await page.locator('.private-plan').allTextContents()){const amounts=[...line.matchAll(/₹([\d,]+)/g)].map(v=>Number(v[1].replaceAll(',','')));assert.equal(amounts[0]+amounts[1],ceilings[i]);assert.equal(line.includes('own-room premium'),i===0);}
  const html=await page.content();for(let j=0;j<ceilings.length;j++)if(i!==j)for(const value of [String(ceilings[j]),new Intl.NumberFormat('en-IN').format(ceilings[j])])assert(!html.includes(value));
  if(i===0)await page.screenshot({path:'/tmp/kaafila-m3-followup-private.png',fullPage:true});
 }
 console.log('Plan cards smoke OK: group and four private views; price provenance, requested order, collapsed itineraries, privacy and 390px layout.');
}finally{await browser.close();if(tripID){const{error}=await client.from('trips').delete().eq('id',tripID);if(error)throw Error('QA cleanup failed');console.log('Plan-card QA trip cleaned up.');}}
