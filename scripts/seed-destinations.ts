// CURATED / VERIFY: illustrative planning values for review, not live quotes or recommendations.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServerClient } from '../src/lib/server/supabase.ts';
export const today = () => new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
export function catalogID(name: string) {
 const hex=createHash('sha256').update(`kaafila/catalog/${name}`).digest('hex');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
export function catalogSeed(checked_on=today()) {
 const rows: [string,string,string,number[],number,string[]][] = [
  ['Goa','India','West',[11,12,1,2],3000,['beach','food','nightlife']],
  ['Gokarna','India','Karnataka',[11,12,1,2],2200,['beach','nature','quiet']],
  ['Rishikesh','India','Uttarakhand',[3,4,9,10,11],2200,['adventure','wellness','nature']],
  ['Manali','India','Himachal Pradesh',[4,5,6,9,10],2500,['nature','adventure']],
  ['Udaipur','India','Rajasthan',[10,11,12,1,2,3],2800,['culture','food']],
  ['Pondicherry','India','Tamil Nadu / Puducherry',[11,12,1,2],2600,['beach','culture','food']],
  ['Coorg','India','Karnataka',[10,11,12,1,2,3],2800,['nature','wellness']],
  ['Jaipur','India','Rajasthan',[10,11,12,1,2,3],2500,['culture','shopping','food']],
  ['Da Nang','Vietnam','Central Vietnam',[2,3,4,5],3500,['beach','culture','food']],
  ['Bali','Indonesia','Bali',[4,5,6,7,8,9],4500,['beach','nature','wellness']],
  ['Bangkok','Thailand','Central Thailand',[11,12,1,2],4000,['food','culture','nightlife','shopping']],
  ['Phuket','Thailand','Southern Thailand',[11,12,1,2,3],4500,['beach','nightlife','adventure']],
 ];
 const destinations=rows.map(([name,country,region,best_months,typical_daily_cost_inr,tags])=>({id:catalogID(name),name,country,region,best_months,typical_daily_cost_inr,tags,
  getting_there:'Verify routes, connections and current fares from the group’s origin before planning.',source:'curated',checked_on,notes:'verify'}));
 const origins=['Delhi','Mumbai','Bengaluru','Jaipur'];
 const transport_bands=destinations.flatMap(destination=>origins.map((origin_city,i)=>({origin_city,destination_id:destination.id,
  mode:origin_city==='Jaipur'&&destination.name==='Jaipur'?'cab':'flight',
  typical_inr_low:origin_city==='Jaipur'&&destination.name==='Jaipur'?300:destination.country==='India'?3500+i*250:10000+i*1000,
  typical_inr_high:origin_city==='Jaipur'&&destination.name==='Jaipur'?1500:destination.country==='India'?9000+i*500:25000+i*1500,
  typical_hours:origin_city==='Jaipur'&&destination.name==='Jaipur'?1:destination.country==='India'?4:8,
  source:'curated',checked_on,notes:'verify'})));
 return {destinations,transport_bands};
}
export function reviewCSV(seed: ReturnType<typeof catalogSeed>) {
 const fields=['table','id','destination_id','name','country','region','best_months','typical_daily_cost_inr','tags','getting_there','origin_city','mode','typical_inr_low','typical_inr_high','typical_hours','source','checked_on','notes'];
 const records=[...seed.destinations.map(r=>({table:'destinations',...r})),...seed.transport_bands.map(r=>({table:'transport_bands',...r}))];
 const cell=(v:unknown)=>`"${String(Array.isArray(v)?v.join('|'):v??'').replaceAll('"','""')}"`;
 return [fields.map(cell).join(','),...records.map(row=>fields.map(f=>cell((row as Record<string,unknown>)[f])).join(','))].join('\n')+'\n';
}
export async function seedCatalog() {
 const seed=catalogSeed();await mkdir('data/seed',{recursive:true});await writeFile('data/seed/catalog-review.csv',reviewCSV(seed));
 const client=createServerClient();
 const destinationsResult=await client.from('destinations').upsert(seed.destinations,{onConflict:'id'});
 if(destinationsResult.error)throw new Error('Could not seed destinations. Check migration and server configuration.');
 const transportResult=await client.from('transport_bands').upsert(seed.transport_bands,{onConflict:'origin_city,destination_id,mode'});
 if(transportResult.error)throw new Error('Could not seed transport bands. Check migration and server configuration.');
 console.log('Seeded 12 destinations and 48 curated/verify transport bands. All values: data/seed/catalog-review.csv');
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href)await seedCatalog();
