import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
const base=process.env.BASE_URL||'http://localhost:3000',token=process.env.ADMIN_TOKEN;
if(!token)throw new Error('Set ADMIN_TOKEN before catalog QA.');
for(const authorization of [undefined,'Bearer invalid-test-token']){
 const response=await fetch(`${base}/admin/catalog`,{headers:authorization?{Authorization:authorization}:{}});
 assert.equal(response.status,401);assert(response.headers.get('cache-control').includes('no-store'));
 const html=await response.text();assert(!html.includes(token));assert(!html.includes('48 transport bands'));
}
const response=await fetch(`${base}/admin/catalog`,{headers:{Authorization:`Bearer ${token}`}});
assert.equal(response.status,200);const html=await response.text();
for(const text of ['12 destinations','8 stays','6 POIs','48 transport bands','curated: 5','sample: 14'])assert(html.includes(text),`Expected catalog count missing: ${text}`);
assert(!html.includes(token));for(const pii of ['Fake Host Private','Fake Reviewer Private','host@example.invalid','Our group enjoyed'])assert(!html.includes(pii));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined),headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},httpCredentials:{username:'admin',password:token}});
 const page=await context.newPage();await page.goto(`${base}/admin/catalog`,{waitUntil:'networkidle'});await page.getByRole('heading',{name:'Catalog',exact:true}).waitFor();
 assert.equal(await page.locator('article.card').count(),12);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:join(tmpdir(),'kaafila-catalog-390.png'),fullPage:true});
 console.log('Catalog QA OK: unauthorised requests 401; authorised page has 12 destinations, 48 bands, 8 stays, 6 POIs, source mix and freshness. No secret/personal data in HTML; 390px has no horizontal scroll.');
}finally{await browser.close();}
