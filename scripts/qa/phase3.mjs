// Browser QA uses only [test] trips; run cleanup:test-data after review.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { setupWindow, intakeSteps, advanceToReadback } from './intake-helpers.mjs';

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined),headless:true});
const base=process.env.BASE_URL||'http://localhost:3000';const screenshots=process.env.QA_OUTPUT_DIR||join(tmpdir(),'kaafila-phase3-qa');await fs.mkdir(screenshots,{recursive:true});
let checks=0;const errors=[];const contexts=[];
async function context(){const c=await browser.newContext({viewport:{width:390,height:844},permissions:['clipboard-read','clipboard-write']});contexts.push(c);return c;}
function watch(p){p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});}
async function mobile(p,label){await p.evaluate(()=>document.fonts.ready);const sizes=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,targets:[...document.querySelectorAll('button,a,input,select,textarea')].filter(e=>e.getBoundingClientRect().height>0).filter(e=>e.getBoundingClientRect().height<47.5).map(e=>({tag:e.tagName,text:e.textContent?.slice(0,35),height:e.getBoundingClientRect().height}))}));assert(sizes.scroll<=390,`${label} overflow: ${JSON.stringify(sizes)}`);assert.equal(sizes.targets.length,0,`${label} small targets: ${JSON.stringify(sizes.targets)}`);checks++;}
async function screenshot(p,name){await p.screenshot({path:`${screenshots}/${name}.png`,fullPage:true});}
async function clickWait(p,name){await p.getByRole('button',{name,exact:true}).click();}
try{
 const orgContext=await context();const org=await orgContext.newPage();watch(org);
 await org.goto(base,{waitUntil:'networkidle'});assert((await org.locator('h1').innerText()).includes('Plan the trip.'));
 await mobile(org,'landing');await screenshot(org,'landing');await org.getByRole('link',{name:'Start a trip'}).click();await org.waitForURL('**/new');
 await mobile(org,'new');await org.getByLabel('Trip name',{exact:true}).fill('[test] Kaafila · four-friend demo');await setupWindow(org);
 await org.getByLabel('Your name',{exact:true}).fill('Me');await org.getByLabel('Friend 1',{exact:true}).fill('Friend One');await org.getByLabel('Friend 2',{exact:true}).fill('Friend Two');
 await org.getByRole('button',{name:'+ Add a friend',exact:true}).click();await org.getByLabel('Friend 3',{exact:true}).fill('Friend Three');await screenshot(org,'new');
 await clickWait(org,'Create trip');await org.waitForURL('**/o/*',{timeout:30000});
 console.log('Created [test] four-member trip.');
 const organiser=org.url();const invite=await org.getByLabel('Invite link',{exact:true}).inputValue();
 await mobile(org,'board');await screenshot(org,'board-waiting');
 await clickWait(org,'Copy link');assert.equal(await org.evaluate(()=>navigator.clipboard.readText()),invite);checks++;
 const whatsapp=await org.getByRole('link',{name:'Share on WhatsApp'}).getAttribute('href');assert(new URL(whatsapp).searchParams.get('text').includes(invite));
 const waitingURL=invite.replace('/j/','/g/');const waiting=await orgContext.newPage();await waiting.goto(waitingURL);await waiting.getByText('Waiting for everyone to answer privately — 0 of 4 done.',{exact:true}).waitFor();assert(await org.getByRole('button',{name:'Reveal the plan to the group',exact:true}).isDisabled());await waiting.close();
 const amounts=[45123,55678,63210,74999];const names=['Me','Friend One','Friend Two','Friend Three'];const links=[];let joinHTML='';
 for(let i=0;i<4;i++){
  const c=await context();const p=await c.newPage();watch(p);await p.goto(invite,{waitUntil:'networkidle'});
  if(i===0){await mobile(p,'join');await screenshot(p,'join');joinHTML=await p.content();}
  await p.getByRole('button',{name:names[i],exact:true}).click();await p.waitForURL('**/m/*');links.push(p.url());
  await p.getByLabel('The most you can spend in total (₹)',{exact:true}).waitFor();
  assert.equal(await p.locator('.shell:visible').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(70, 3, 13)');assert(await p.getByText('only you',{exact:true}).isVisible());
  if(i===1){await p.getByRole('button',{name:'I’m fine with whatever the group decides',exact:true}).click();await p.getByRole('heading',{name:'Fair to you. Not just the group.'}).waitFor();await mobile(p,'refusal');await screenshot(p,'refusal');await clickWait(p,'Close for now');await p.getByText('Your answer is still needed.',{exact:false}).waitFor();}
  await p.getByLabel('The most you can spend in total (₹)',{exact:true}).fill(String(amounts[i]));
  assert.equal(await p.getByLabel('The most you can spend in total (₹)',{exact:true}).inputValue(),new Intl.NumberFormat('en-IN').format(amounts[i]));
  await intakeSteps(p,{first:i===0,datesDeferred:i===2,check:i===0?mobile:async()=>{}});if(i===0){await mobile(p,'intake');await screenshot(p,'intake');}
  await clickWait(p,'Check my answer');await p.getByRole('heading',{name:'Here’s what I noted'}).waitFor();
  if(i===0){await mobile(p,'readback');await screenshot(p,'readback');assert((await p.locator('main:visible').innerText()).includes('No hostel dorms · No red-eye flights'));for(const ownText of ['2026-12-04','food','culture','4 of 5','My own room','Jain','Synthetic note'])assert((await p.locator('main:visible').innerText()).includes(ownText));await clickWait(p,'Edit');await p.getByRole('heading',{name:'What works for you?'}).waitFor();assert.equal(await p.getByLabel('The most you can spend in total (₹)',{exact:true}).inputValue(),'45,123');await advanceToReadback(p);}
  const confirmationStarted=Date.now();await clickWait(p,'Confirm');await p.getByRole('heading',{name:/^(Done\.|Your part of the plan\.)$/,exact:true}).waitFor();if(i===3){const elapsed=Date.now()-confirmationStarted;assert(elapsed<20000,`Generation took ${elapsed}ms`);console.log(`READY to three plans: ${elapsed}ms`);}await mobile(p,'confirmed');console.log(`Member ${i+1} confirmed.`);if(i===0){await screenshot(p,'confirmed');await org.waitForFunction(() => [...document.querySelectorAll('.counter')].some(e => e.textContent === '1 of 4 confirmed'), undefined, {timeout:16000});checks++;}
  // Another invite holder must not receive this already-claimed private URL.
  if(i===0){const outsider=await orgContext.newPage();await outsider.goto(invite);await outsider.getByRole('button',{name:'Me',exact:true}).click();await outsider.waitForURL('**/j/*?claimed=1');assert(!(await outsider.content()).includes('45123'));await outsider.close();checks++;}
 }
 await org.bringToFront();await org.reload({waitUntil:'networkidle'});await org.getByText('4 of 4 confirmed',{exact:true}).waitFor({timeout:16000});
 const reveal=org.getByRole('button',{name:'Reveal the plan to the group',exact:true});assert(await reveal.isEnabled());
 await mobile(org,'ready board');await screenshot(org,'board-ready');
 const html=await org.content();for(const amount of amounts){assert(!html.includes(String(amount)),'Ceiling leaked in organiser HTML');assert(!html.includes(new Intl.NumberFormat('en-IN').format(amount)),'Formatted ceiling leaked');}
 for(const privateText of ['Synthetic note','Synthetic private day','ceiling_inr','deal_breakers','available_dates','interests','room_pref','food_pref','Private M1','2026-12-04','Hostel dorms','Red-eye flights'])assert(!html.includes(privateText),`Private field leaked: ${privateText}`);
 for(const link of links)assert(!joinHTML.includes(link.split('/').pop()),'Member token leaked into join HTML');

 const readyGroup=await orgContext.newPage();await readyGroup.goto(waitingURL);assert.equal(await readyGroup.locator('.option-card').count(),3);await readyGroup.close();
 await reveal.click();await org.getByLabel('Group plan link',{exact:true}).waitFor();const groupURL=await org.getByLabel('Group plan link',{exact:true}).inputValue();
 const publishedHTML=await org.content();for(const amount of amounts){assert(!publishedHTML.includes(String(amount)));assert(!publishedHTML.includes(new Intl.NumberFormat('en-IN').format(amount)));}
 await clickWait(org,'Copy group link');assert.equal(await org.evaluate(()=>navigator.clipboard.readText()),groupURL);
 const sharePlan=await org.getByRole('link',{name:'Share plan on WhatsApp'}).getAttribute('href');assert(new URL(sharePlan).searchParams.get('text')===`The plan for [test] Kaafila · four-friend demo is ready — ${groupURL}`);
 const group=await orgContext.newPage();watch(group);await group.goto(groupURL,{waitUntil:'networkidle'});
 assert.equal(await group.locator('.group-maximum').count(),0);assert.equal(await group.locator('details[open]').count(),0);assert.equal(await group.getByText('See day by day',{exact:true}).count(),3);await group.locator('details').first().locator('summary').click();assert.equal(await group.locator('details').first().getByRole('heading',{name:/^Day /}).count(),4);assert.equal(await group.locator('.option-card').count(),3);await mobile(group,'published group');await screenshot(group,'group-published');
 const groupText=await group.locator('main:visible').innerText();for(const name of names)assert(!new RegExp('\\b'+name+'\\b').test(groupText),'Member name shown in group plan');
 const groupHTML=await group.content();for(const amount of amounts){assert(!groupHTML.includes(String(amount)));assert(!groupHTML.includes(new Intl.NumberFormat('en-IN').format(amount)));}
 for(const text of ['Hostel dorms','Red-eye flights','deal_breakers','ceiling_inr','Synthetic private day','Synthetic note'])assert(!groupHTML.includes(text),`Private field in group HTML: ${text}`);
 console.log('Published group: three grounded full plans, no ceilings or private fields.');
 for(let i=0;i<4;i++){
   const own=await contexts[i+1].newPage();watch(own);await own.goto(links[i],{waitUntil:'networkidle'});await own.getByRole('heading',{name:'Your part of the plan.'}).waitFor();
   const ownHTML=await own.content();const privateLines=await own.locator('.private-plan').allTextContents();assert.equal(privateLines.length,3);
   for(const line of privateLines){const values=[...line.matchAll(/₹([\d,]+)/g)].map(m=>Number(m[1].replaceAll(',','')));assert.equal(values[0]+values[1],amounts[i]);assert(values[0]<=amounts[i]);assert.equal(line.includes('own-room premium'),i===0);}
   for(let j=0;j<4;j++)if(j!==i)for(const value of [String(amounts[j]),new Intl.NumberFormat('en-IN').format(amounts[j])])assert(!ownHTML.includes(value),`Other ceiling leaked: ${value}`);
   await mobile(own,'private plan');console.log(`Member ${i+1} private view: isolated ceiling and spare.`);if(i===0){await screenshot(own,'private-plan');await clickWait(own,'Edit my answer');await own.getByLabel('The most you can spend in total (₹)',{exact:true}).waitFor();assert.equal(await own.getByLabel('The most you can spend in total (₹)',{exact:true}).inputValue(),'45,123');await advanceToReadback(own);}await own.close();
   // Restore publication for later members' views, then repeat the edit guard after all private assertions.
   if(i===0){const p=await contexts[1].newPage();await p.goto(links[0]);await clickWait(p,'Confirm');await p.getByRole('heading',{name:/^(Done\.|Your part of the plan\.)$/,exact:true}).waitFor();await org.reload();await clickWait(org,'Reveal the plan to the group');await org.getByLabel('Group plan link',{exact:true}).waitFor();await p.close();}
 }
 const edit=await contexts[2].newPage();await edit.goto(links[1]);await clickWait(edit,'Edit my answer');await edit.getByLabel('The most you can spend in total (₹)',{exact:true}).waitFor();
 await group.reload({waitUntil:'networkidle'});await group.getByText('Plan updating — someone changed their answer.',{exact:true}).waitFor();assert.equal(await group.locator('.group-maximum').count(),0);assert.equal(await group.locator('.option-card').count(),0);await screenshot(group,'group-updating');
 await org.reload({waitUntil:'networkidle'});assert(await org.getByRole('button',{name:'Reveal the plan to the group',exact:true}).isDisabled());await org.getByText('Answered — needs to confirm',{exact:true}).waitFor();
 checks+=12;

 const bad=await orgContext.newPage();await bad.goto(base+'/m/invalid');await bad.getByRole('heading',{name:'This link isn’t available.'}).waitFor();await mobile(bad,'invalid link');assert.equal(await bad.locator('.shell:visible').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(249, 239, 217)');await screenshot(bad,'invalid');await bad.close();
 assert.equal(errors.length,0,JSON.stringify(errors));
 const output={landing:base,newTrip:base+'/new',organiser,invite,group:groupURL,members:links,mobileChecks:checks,browserErrors:errors,screenshots};await fs.writeFile(join(screenshots,'urls.json'),JSON.stringify(output,null,2));console.log(JSON.stringify(output,null,2));
}finally{await browser.close()}
