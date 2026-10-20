import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const writes=vi.hoisted(()=>({pois:vi.fn(),tags:vi.fn(),eq:vi.fn()}));
vi.mock('../../src/lib/server/supabase.ts',()=>({createServerClient:()=>({from:(table:string)=>{
 if(table==='destinations')return{select:()=>({order:async()=>({data:[{id:'goa-id',name:'Goa',country:'India'}],error:null})})};
 if(table==='pois')return{upsert:writes.pois};
 if(table==='stays')return{select:async()=>({data:[{id:'stay-id',url:'https://example.invalid/goa/sample-1',tags:['sample']}],error:null}),update:writes.tags};
 throw new Error('Unexpected test table');
}})}));
import { ingestPlaces } from '../../scripts/ingest/google-places.ts';
import { tagReviews } from '../../scripts/ingest/tag-reviews.ts';
beforeEach(()=>{writes.pois.mockReset().mockResolvedValue({error:null});writes.eq.mockReset().mockResolvedValue({error:null});writes.tags.mockReset().mockReturnValue({eq:writes.eq});});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('fetches all six live Places categories with an IDs-only mask and upserts minimal rows',async()=>{
 vi.stubEnv('GOOGLE_PLACES_API_KEY','synthetic-places-key');vi.stubEnv('PLACES_PER_CATEGORY','3');
 const fetch=vi.fn(async(_url:string,init:RequestInit)=>{const body=JSON.parse(init.body as string);return new Response(JSON.stringify({places:[{id:`id-${body.textQuery.split(' ')[0]}`,displayName:{text:'Restricted content'},rating:4.5,reviews:[{text:'Never persist'}]}]}));});
 vi.stubGlobal('fetch',fetch);await ingestPlaces();expect(fetch).toHaveBeenCalledTimes(6);
 for(const[uri,init]of fetch.mock.calls){expect(uri).toBe('https://places.googleapis.com/v1/places:searchText');expect((init.headers as Record<string,string>)['X-Goog-FieldMask']).toBe('places.id');expect(JSON.parse(init.body as string)).toMatchObject({pageSize:3});}
 const rows=writes.pois.mock.calls[0][0];expect(rows).toHaveLength(6);
 expect(JSON.stringify(rows)).not.toMatch(/Restricted content|Never persist/);
 expect(rows.every((r:{source:string;name:unknown;rating:unknown})=>r.source==='places'&&r.name===null&&r.rating===null)).toBe(true);
});
it('does not hide a configured Places failure behind sample data or print a provider error body',async()=>{
 vi.stubEnv('GOOGLE_PLACES_API_KEY','synthetic-places-key');vi.stubGlobal('fetch',vi.fn(async()=>new Response('private provider detail',{status:503})));
 await expect(ingestPlaces()).rejects.toThrow('HTTP 503; provider body omitted');expect(writes.pois).not.toHaveBeenCalled();
});
it('optional tagging sends de-identified text and stores only allowlisted tags, even if model returns other fields',async()=>{
 vi.stubEnv('GEMINI_API_KEY','synthetic-gemini-key');vi.stubEnv('CATALOG_TAG_MODEL','synthetic-model');
 const fetch=vi.fn(async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({tags:['quiet','walkable'],review_text:'Provider text never stored'})}]}}]})));
 vi.stubGlobal('fetch',fetch);await tagReviews();expect(fetch).toHaveBeenCalledTimes(1);
 const args=fetch.mock.calls as unknown as [string,RequestInit][];
 const request=JSON.stringify(args[0][1].body);expect(request).not.toMatch(/Fake Host Private|Fake Reviewer Private|host@example|reviewer@example/);
 expect(writes.tags).toHaveBeenCalledWith({tags:['sample','quiet','walkable']});expect(writes.eq).toHaveBeenCalledWith('id','stay-id');
 expect(JSON.stringify(writes.tags.mock.calls)).not.toContain('Provider text never stored');
});
