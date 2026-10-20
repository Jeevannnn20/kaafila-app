// Uses synthetic [test] data only. Run cleanup:test-data after this check.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { setupWindow } from './intake-helpers.mjs';
const base = process.env.BASE_URL || 'https://kaafila-app.vercel.app';
assert.equal((await fetch(base)).status, 200, 'Landing must return HTTP 200');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined), headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/new`, { waitUntil: 'networkidle' });
  await page.getByLabel('Trip name', { exact: true }).fill(`[test] Production smoke ${Date.now()}`);
  if(await page.getByLabel('Origin city',{exact:true}).count())await setupWindow(page);
  await page.getByLabel('Your name', { exact: true }).fill('Smoke organiser');
  await page.getByLabel('Friend 1', { exact: true }).fill('Smoke friend one');
  await page.getByLabel('Friend 2', { exact: true }).fill('Smoke friend two');
  await page.getByRole('button', { name: 'Create trip', exact: true }).click();
  await page.waitForURL('**/o/*', { timeout: 30000 });
  const invite = await page.getByLabel('Invite link', { exact: true }).inputValue();
  assert.equal(new URL(invite).origin, base, 'Invite must use the live origin');
  await page.goto(invite, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Which one is you?' }).waitFor();
  assert.equal(await page.locator('.name-button').count(), 3);
  await page.getByRole('button', { name: 'Smoke organiser', exact: true }).click();
  await page.waitForURL('**/m/*', { timeout: 30000 });
  await page.getByRole('heading', { name: 'What works for you?', exact: true }).waitFor();
  await page.getByText('only you', { exact: true }).waitFor();
  assert.equal(await page.locator('.shell:visible').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(70, 3, 13)');
  assert.equal(await page.locator('.progress-dots li').count(), 8);
  await page.getByLabel('The most you can spend in total (₹)', { exact: true }).fill('45000');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('heading', { name: 'When can you go?', exact: true }).waitFor();
  assert.equal(await page.getByLabel('Available from 1', { exact: true }).getAttribute('min'), '2026-12-01');
  assert.equal(await page.getByLabel('Available until 1', { exact: true }).getAttribute('max'), '2026-12-20');
  const scripts = await page.locator('script[src]').evaluateAll(nodes => nodes.map(node => node.src));
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (key) for (const src of scripts) {
    const body = await (await fetch(src)).text();
    if (body.includes(key)) throw new Error('Server credential found in public JavaScript');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log('Production smoke OK: landing 200, [test] trip created, live-domain invite opened, private eight-step intake opened, calendar bounds checked, no mobile overflow.');
  if (key) console.log('Public JavaScript checked: no Supabase server key.');
} finally { await browser.close(); }
