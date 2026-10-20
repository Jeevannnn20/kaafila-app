import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {createClient} from '@supabase/supabase-js';
import {setupWindow} from './intake-helpers.mjs';
const base=process.env.BASE_URL||'http://localhost:3001';
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const {data:rows,error}=await db.from('destinations').select('name').order('name');if(error)throw Error('Catalog verification failed');
const names=rows.map(r=>r.name), title=`[test] destination picker ${Date.now()}`;
const browser=await chromium.launch({executablePath:existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined,headless:true});
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 for(const custom of [false,true]){
  await page.goto(`${base}/new`);const picker=page.getByLabel('Destination',{exact:true});await picker.waitFor();
  assert.deepEqual(await picker.locator('option').allTextContents(),[...names,'Other']);
  await page.getByLabel('Destination mode',{exact:true}).selectOption('open');assert.equal(await picker.count(),0);
  await page.getByLabel('Destination mode',{exact:true}).selectOption('shortlist');await page.getByLabel('Destination shortlist',{exact:true}).waitFor();
  await page.getByLabel('Destination mode',{exact:true}).selectOption('fixed');
  const destination=custom?'Synthetic custom destination':names.find(n=>!['Goa','Da Nang','Other'].includes(n));assert(destination);
  await picker.selectOption(custom?'Other':destination);
  if(custom)await page.getByLabel('Where are you thinking?',{exact:true}).fill(destination);
  await page.getByLabel('Trip name',{exact:true}).fill(title);await setupWindow(page);
  await page.getByLabel('Your name',{exact:true}).fill('Synthetic organiser');await page.getByLabel('Friend 1',{exact:true}).fill('Synthetic One');await page.getByLabel('Friend 2',{exact:true}).fill('Synthetic Two');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(!custom){
   await page.getByLabel('Trip length (nights)',{exact:true}).fill('30');
   await page.getByRole('button',{name:'Create trip',exact:true}).click();
   await page.getByText('Your window allows 19 nights, but the trip is 30 nights. Extend the window or shorten the trip.',{exact:true}).waitFor();
   assert.equal(await page.getByLabel('Trip name',{exact:true}).inputValue(),title);
   assert.equal(await page.getByLabel('Window starts',{exact:true}).inputValue(),'2026-12-01');
   assert.equal(await page.getByLabel('Origin city',{exact:true}).inputValue(),'Delhi');
   await page.getByLabel('Trip length (nights)',{exact:true}).fill('3');
  }
  await page.getByRole('button',{name:'Create trip',exact:true}).click();await page.waitForURL('**/o/*',{timeout:30000});
  const {data:trips,error:tripError}=await db.from('trips').select('destination').eq('name',title);assert(!tripError);assert(trips.some(t=>t.destination===destination));
 }
 console.log(`Destination picker QA OK: all ${names.length} catalog destinations + Other; catalog/custom submissions accepted; shortlist/open preserved; no overflow at 390px.`);
}finally{
 await browser.close();const {error}=await db.from('trips').delete().eq('name',title);if(error)throw Error('Destination QA cleanup failed');console.log('Destination QA test trips cleaned up.');
}
