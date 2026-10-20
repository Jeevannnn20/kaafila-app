import assert from 'node:assert/strict';
export async function setupWindow(page) {
  await page.getByLabel('Origin city', { exact: true }).fill('Delhi');
  await page.getByLabel('Window starts', { exact: true }).fill('2026-12-01');
  await page.getByLabel('Window ends', { exact: true }).fill('2026-12-20');
  await page.getByLabel('Trip length (nights)', { exact: true }).fill('3');
}
export async function intakeSteps(page, { first=false, check=async()=>{}, datesDeferred=false } = {}) {
  const next=async()=>page.getByRole('button',{name:'Next',exact:true}).click();
  await next(); await page.getByRole('heading',{name:'When can you go?',exact:true}).waitFor(); await check(page,'dates');
  assert.equal(await page.getByLabel('Available from 1',{exact:true}).getAttribute('min'),'2026-12-01');
  assert.equal(await page.getByLabel('Available until 1',{exact:true}).getAttribute('max'),'2026-12-20');
  if(datesDeferred){
    await page.getByRole('button',{name:'I’m flexible on dates',exact:true}).click();
    await page.getByRole('heading',{name:'Fair to you. Not just the group.'}).waitFor();
    await page.getByRole('button',{name:'Close for now',exact:true}).click();
    await page.getByText('Your answer is still needed.',{exact:false}).waitFor();
  }
  await page.getByLabel('Available from 1',{exact:true}).fill('2026-12-04');
  await page.getByLabel('Available until 1',{exact:true}).fill('2026-12-12');
  if(first){await page.getByRole('button',{name:'Add another range',exact:true}).click();await page.getByLabel('Available from 2',{exact:true}).fill('2026-12-16');await page.getByLabel('Available until 2',{exact:true}).fill('2026-12-20');}
  await next();await page.getByRole('heading',{name:'What draws you in?',exact:true}).waitFor();await check(page,'interests');
  if(first){for(const name of ['food','culture','nature','wellness'])await page.getByRole('button',{name,exact:true}).click();assert(await page.getByRole('button',{name:'beach',exact:true}).isDisabled());}
  await next();await page.getByRole('heading',{name:'What’s your pace?',exact:true}).waitFor();await check(page,'pace');
  if(first){const slider=page.getByRole('slider');await slider.focus();await slider.press('Home');await slider.press('ArrowRight');await slider.press('ArrowRight');await slider.press('ArrowRight');assert.equal(await slider.inputValue(),'4');}
  await next();await page.getByRole('heading',{name:'How do you like to stay?',exact:true}).waitFor();await check(page,'rooms');
  if(first)await page.getByRole('radio',{name:'My own room',exact:true}).check();
  await next();await page.getByRole('heading',{name:'What works at the table?',exact:true}).waitFor();await check(page,'food');
  if(first)await page.getByRole('radio',{name:'Jain',exact:true}).check();
  await next();await page.getByRole('heading',{name:'What’s a deal-breaker?',exact:true}).waitFor();await check(page,'deal-breakers');
  if(first){await page.getByRole('button',{name:'Hostel dorms',exact:true}).click();await page.getByRole('button',{name:'Red-eye flights',exact:true}).click();}
  await next();await page.getByRole('heading',{name:'Anything else?',exact:true}).waitFor();await check(page,'notes');
  if(first){await page.getByLabel('Anything else?',{exact:false}).fill('Synthetic note — no seafood\nIdeal day: Synthetic private day — a slow breakfast');}
}
export async function advanceToReadback(page) {
  // Used after Edit: all answers must remain prefilled throughout the eight steps.
  for(let i=0;i<7;i++)await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Check my answer',exact:true}).click();
  await page.getByRole('heading',{name:'Here’s what I noted'}).waitFor();
}
