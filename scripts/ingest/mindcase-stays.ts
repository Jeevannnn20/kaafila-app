import { pathToFileURL } from 'node:url';
import { createServerClient } from '../../src/lib/server/supabase.ts';
import { today } from '../seed-destinations.ts';
import { canonicalURL, dedupeBy, listingRows, number, object, rawFiles, readJSON, text } from './shared.ts';
const kinds=['hotel','hostel','homestay','villa','apartment'] as const;
export function normalizeStay(value:unknown,destinations:Map<string,string>,source:'sample'|'mindcase',checked_on=today()) {
 const wrapper=object(value),row=Object.keys(object(wrapper.listing)).length?object(wrapper.listing):wrapper;
 const pricing=object(row.pricing),price=object(row.price_per_night??row.price??pricing.nightly);
 const destination=text(row.destination??row.city??wrapper.destination).toLowerCase();const destination_id=destinations.get(destination);
 const name=text(row.name??row.title??row.property_name),url=canonicalURL(row.url??row.listing_url??row.property_url);
 const kind=text(row.kind??row.property_type??row.type).toLowerCase().replaceAll(' ','_');
 const aliases:Record<string,string>={entire_home:'apartment',entire_rental_unit:'apartment',guesthouse:'homestay',home_stay:'homestay'};
 const mapped=aliases[kind]||kind;
 const explicit=number(row.price_per_night_inr),currency=text(price.currency??row.currency??pricing.currency).toUpperCase();
 const amount=explicit??number(price.amount??price.value??row.price_per_night??pricing.nightly??row.price);
 const sleeps=number(row.sleeps??row.accommodates??row.capacity??row.max_guests),rooms=number(row.rooms??row.bedrooms??row.room_count);
 const rawRating=number(object(row.rating).value??row.rating??row.review_score),scale=number(row.rating_scale)??(row.review_score!==undefined?10:5);
 const rating=rawRating===null?null:rawRating/scale*5;
 if(!destination_id||!name||!kinds.includes(mapped as typeof kinds[number])||!amount||!Number.isInteger(amount)||amount<=0||
  (explicit===null&&currency!=='INR')||!sleeps||!Number.isInteger(sleeps)||!rooms||!Number.isInteger(rooms)||sleeps<1||rooms<1||
  (rating!==null&&(!Number.isFinite(rating)||rating<0||rating>5)))throw new Error('Invalid stay row');
 // Allowlist only. No host, reviewer, review text, phone, email, images or raw JSON survives.
 const allowed=new Set(['sample','hotel','hostel','homestay','villa','apartment','group_stay','beach','food','nightlife','nature','culture','adventure','shopping','wellness','quiet','walkable','dorm','good_for_groups','nightlife_nearby','dorm_style']);
 const tags=Array.isArray(row.tags)?row.tags.filter((t):t is string=>typeof t==='string'&&allowed.has(t)):[];
 return {destination_id,name,kind:mapped,price_per_night_inr:amount,sleeps,rooms,rating,tags:[...new Set(tags)],url,source,checked_on};
}
export async function ingestMindcase() {
 const client=createServerClient();const{data:destinations,error}=await client.from('destinations').select('id,name');
 if(error||!destinations?.length)throw new Error('Seed destinations before importing stays.');
 const lookup=new Map<string,string>(destinations.map(d=>[d.name.toLowerCase(),d.id]));
 const rows:ReturnType<typeof normalizeStay>[]=[];let skipped=0;
 for(const file of await rawFiles('data/raw/mindcase'))for(const row of listingRows(await readJSON(file))){
  try{rows.push(normalizeStay(row,lookup,file.endsWith('/_sample.json')?'sample':'mindcase'));}catch{skipped++;}
 }
 const unique=dedupeBy(rows,row=>row.url);
 if(unique.length){const{error}=await client.from('stays').upsert(unique,{onConflict:'url'});if(error)throw new Error('Stay import failed. Check catalog schema and server configuration.');}
 console.log(`Stays: ${unique.length} unique rows upserted; ${rows.length-unique.length} duplicate URLs merged; ${skipped} invalid rows skipped. Personal fields discarded.`);
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href)await ingestMindcase();
