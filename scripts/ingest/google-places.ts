import { pathToFileURL } from 'node:url';
import { createServerClient } from '../../src/lib/server/supabase.ts';
import { today } from '../seed-destinations.ts';
import { categories, dedupeBy, number, object, readJSON, text } from './shared.ts';
export function normalizeSamplePOI(value:unknown,destinations:Map<string,string>,checked_on=today()) {
 const row=object(value),destination_id=destinations.get(text(row.destination).toLowerCase());
 const name=text(row.name),category=text(row.category),place_id=text(row.place_id);
 const rating=number(row.rating),price_level=number(row.price_level),lat=number(row.lat),lng=number(row.lng);
 if(!destination_id||!name.startsWith('Sample ')||!place_id.startsWith('sample-')||!categories.includes(category as typeof categories[number])||
  (rating!==null&&(rating<0||rating>5))||(price_level!==null&&(!Number.isInteger(price_level)||price_level<0||price_level>4))||
  (lat!==null&&(lat< -90||lat>90))||(lng!==null&&(lng< -180||lng>180)))throw new Error('Invalid sample POI');
 return {destination_id,name,category,tags:['sample',category],rating,price_level,lat,lng,place_id,source:'sample',checked_on};
}
// Live Google data: persist exempt place IDs and our own query metadata only.
// No Google names, ratings, coordinates, reviews, photos or attributions are cached.
export function normalizeGoogleIDs(payload:unknown,destination_id:string,category:string,checked_on=today()) {
 const places=object(payload).places;
 if(places!==undefined&&!Array.isArray(places))throw new Error('Invalid Places response');
 return (Array.isArray(places)?places:[]).map(place=>{
  const place_id=text(object(place).id);if(!place_id||place_id.length>255)throw new Error('Missing place ID');
  return {destination_id,name:null,category,tags:[category],rating:null,price_level:null,lat:null,lng:null,place_id,source:'places',checked_on};
 });
}
export async function ingestPlaces() {
 const client=createServerClient();const{data:destinations,error}=await client.from('destinations').select('id,name,country').order('name');
 if(error||!destinations?.length)throw new Error('Seed destinations before importing POIs.');
 const key=process.env.GOOGLE_PLACES_API_KEY;const rows:(ReturnType<typeof normalizeSamplePOI>|ReturnType<typeof normalizeGoogleIDs>[number])[]=[];
 if(!key){
  const root=object(await readJSON('data/raw/places/_sample.json'));if(!Array.isArray(root.pois))throw new Error('Missing sample POIs');
  const lookup=new Map<string,string>(destinations.map(d=>[d.name.toLowerCase(),d.id]));
  for(const row of root.pois)rows.push(normalizeSamplePOI(row,lookup));
 }else{
  const size=Number(process.env.PLACES_PER_CATEGORY||5);if(!Number.isInteger(size)||size<1||size>20)throw new Error('PLACES_PER_CATEGORY must be between 1 and 20.');
  for(const destination of destinations)for(const category of categories){
   const response=await fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':'places.id'},body:JSON.stringify({textQuery:`${category} in ${destination.name}, ${destination.country}`,pageSize:size}),signal:AbortSignal.timeout(30000)});
   if(!response.ok)throw new Error(`Places request failed with HTTP ${response.status}; provider body omitted.`);
   rows.push(...normalizeGoogleIDs(await response.json(),destination.id,category));
  }
 }
 const unique=dedupeBy(rows,row=>row.place_id);
 if(unique.length){const{error}=await client.from('pois').upsert(unique,{onConflict:'place_id'});if(error)throw new Error('POI import failed. Check catalog schema and server configuration.');}
 console.log(`POIs: ${unique.length} unique ${key?'places (IDs and query metadata only)':'sample'} rows upserted.`);
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href)await ingestPlaces();
