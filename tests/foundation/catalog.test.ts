import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalogSeed, reviewCSV } from '../../scripts/seed-destinations.ts';
import { normalizeStay } from '../../scripts/ingest/mindcase-stays.ts';
import { normalizeSamplePOI, normalizeGoogleIDs } from '../../scripts/ingest/google-places.ts';
import { canonicalURL, dedupeBy, listingRows } from '../../scripts/ingest/shared.ts';
import { cleanReviewText, parseReviewTags, tagReviews } from '../../scripts/ingest/tag-reviews.ts';
import { validAdminToken, adminTokenFromHeader } from '../../src/lib/server/admin.ts';
import { getCatalogOverview } from '../../src/lib/server/catalog.ts';
const lookup=new Map([['goa','00000000-0000-4000-a000-000000000001']]);
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('seeds twelve fixed destinations and every origin/destination pair; CSV contains every value',()=>{
 const seed=catalogSeed('2026-10-21');expect(seed.destinations).toHaveLength(12);expect(seed.transport_bands).toHaveLength(48);
 expect(new Set(seed.destinations.map(d=>d.id)).size).toBe(12);
 for(const destination of seed.destinations){expect(destination.source).toBe('curated');expect(destination.notes).toContain('verify');expect(seed.transport_bands.filter(t=>t.destination_id===destination.id).map(t=>t.origin_city)).toEqual(['Delhi','Mumbai','Bengaluru','Jaipur']);}
 const csv=reviewCSV(seed);expect(csv.trim().split('\n')).toHaveLength(61);
 for(const row of [...seed.destinations,...seed.transport_bands])for(const value of Object.values(row))expect(csv).toContain(String(Array.isArray(value)?value.join('|'):value).replaceAll('"','""'));
});
it('imports eight fake Booking/Airbnb-shaped stays using only safe fields',async()=>{
 const input=JSON.parse(await readFile('data/raw/mindcase/_sample.json','utf8'));
 const rows=listingRows(input).map(r=>normalizeStay(r,lookup,'sample','2026-10-21'));expect(rows).toHaveLength(8);
 for(const row of rows){expect(row.name).toMatch(/^Sample /);expect(Object.keys(row).sort()).toEqual(['destination_id','name','kind','price_per_night_inr','sleeps','rooms','rating','tags','url','source','checked_on'].sort());}
 const json=JSON.stringify(rows);for(const pii of ['Fake Host Private','Fake Reviewer Private','host@example','reviewer@example','9000000000','Our group enjoyed','reviews','tracking='])expect(json).not.toContain(pii);
});
it('canonicalises listing URLs and merges duplicates, never guesses foreign currency as INR',()=>{
 const a={destination:'Goa',name:'Sample Hotel',kind:'hotel',price_per_night_inr:2000,sleeps:2,rooms:1,url:'https://www.booking.com/hotel/in/example.en-gb.html?email=private@example.invalid',tags:['quiet','host_personal_name']};
 const first=normalizeStay(a,lookup,'mindcase');const second=normalizeStay({...a,url:'https://booking.com/hotel/in/example.html#tracking',price_per_night_inr:2500},lookup,'mindcase');
 expect(first.tags).toEqual(['quiet']);expect(dedupeBy([first,second],r=>r.url)).toEqual([second]);
 expect(canonicalURL('https://www.airbnb.co.in/rooms/123/?tracking=host')).toBe('https://airbnb.com/rooms/123');
 expect(()=>normalizeStay({...a,price_per_night_inr:undefined,price:{amount:25,currency:'USD'}},lookup,'mindcase')).toThrow();
 expect(()=>canonicalURL('https://secret:password@example.invalid/listing')).toThrow();
});
it('loads six fake POI categories and persists only IDs from live Google responses',async()=>{
 const fixture=JSON.parse(await readFile('data/raw/places/_sample.json','utf8'));
 const rows=fixture.pois.map((r:unknown)=>normalizeSamplePOI(r,lookup,'2026-10-21'));
 expect(rows).toHaveLength(6);expect(new Set(rows.map((r:{category:string})=>r.category)).size).toBe(6);
 expect(JSON.stringify(rows)).not.toMatch(/reviewer|reviews|phone|Must never/);
 const live=normalizeGoogleIDs({places:[{id:'real-provider-place-id',displayName:{text:'Do not cache'},rating:4.7,location:{latitude:15,longitude:73},reviews:[{text:'Private review'}]}]},lookup.get('goa')!,'food');
 expect(live[0]).toMatchObject({place_id:'real-provider-place-id',name:null,rating:null,lat:null,lng:null,source:'places'});
 expect(JSON.stringify(live)).not.toMatch(/Do not cache|Private review|reviews/);
});
it('removes known host/reviewer names, contacts and links before optional tagging; accepts only tags',()=>{
 const text=cleanReviewText({host:{name:'Alice Host'},reviews:[{reviewer:{name:'Bob Guest'},text:'Alice Host helped Bob Guest. Email bob@example.invalid, call +91 98765 43210 or https://example.invalid. Quiet, walkable rooms.'}]});
 for(const pii of ['Alice Host','Bob Guest','bob@example','98765','https://'])expect(text).not.toContain(pii);
 expect(text).toContain('Quiet, walkable');expect(parseReviewTags({tags:['quiet','walkable','quiet'],review_text:'discard me'})).toEqual(['quiet','walkable']);
 expect(()=>parseReviewTags({tags:['private_person_name']})).toThrow();
});
it('skips review tagging with no key, without calling a provider or constructing a DB client',async()=>{
 vi.stubEnv('GEMINI_API_KEY','');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');
 const fetch=vi.fn();vi.stubGlobal('fetch',fetch);await tagReviews();expect(fetch).not.toHaveBeenCalled();
});
describe('admin server authorization',()=>{
 it('fails closed with no configured token and rejects missing/wrong tokens before any database access',async()=>{
  vi.stubEnv('ADMIN_TOKEN','synthetic-admin-test-token');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');
  expect(validAdminToken(undefined)).toBe(false);expect(validAdminToken('wrong')).toBe(false);
  await expect(getCatalogOverview(undefined)).rejects.toThrow('AdminUnauthorized');await expect(getCatalogOverview('wrong')).rejects.toThrow('AdminUnauthorized');
  expect(adminTokenFromHeader('Basic '+Buffer.from('admin:synthetic-admin-test-token').toString('base64'))).toBe('synthetic-admin-test-token');
  expect(adminTokenFromHeader('Basic '+Buffer.from('someone:synthetic-admin-test-token').toString('base64'))).toBeUndefined();
  expect(validAdminToken('synthetic-admin-test-token')).toBe(true);vi.stubEnv('ADMIN_TOKEN','');expect(validAdminToken('synthetic-admin-test-token')).toBe(false);
 });
});
