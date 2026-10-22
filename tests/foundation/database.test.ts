import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { createDataLayer } from '../../src/lib/server/data.ts';
import type { CommandStore } from '../../src/lib/server/types.ts';

let db: PGlite;
const store: CommandStore = { async call<T>(action: string, args: Record<string, unknown>): Promise<T> {
  const result = await db.query<{ result: T }>('select public.kaafila_command($1,$2::jsonb) as result', [action, JSON.stringify(args)]);
  return result.rows[0].result;
} };
const api = createDataLayer(store, 'http://localhost:3000');
const privateInput = (ceiling_inr: number) => ({ ceiling_inr, deal_breakers: ['dorm'], ideal_day: 'Quiet beach' });
async function trip(names = ['One', 'Two', 'Three']) {
  const result = await api.createTrip({ name: 'Integration sample', destination: 'Goa', memberNames: names });
  const members = (await db.query<{ member_token: string; id: string }>('select id,member_token from public.members where trip_id=$1 order by display_name', [result.trip_id])).rows;
  return { ...result, members, organiser: result.organiser_link.split('/').pop()!, invite: result.invite_link.split('/').pop()! };
}
async function ready() {
  const t = await trip();
  for (const [i, m] of t.members.entries()) { await api.submitPrivate(m.member_token, privateInput(45000 + i * 10000)); await api.confirmPrivate(m.member_token); }
  return t;
}
async function state(id: string) { return (await db.query<{ status: string }>('select status from public.trips where id=$1', [id])).rows[0].status; }

beforeAll(async () => {
  db = new PGlite();
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  for (const file of (await readdir('supabase/migrations')).filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
  }
});
beforeEach(async () => { await db.exec('TRUNCATE public.trips,public.options CASCADE'); });
afterAll(async () => { await db.close(); });

describe('actual SQL migration and server facade', () => {
  it('creates opaque 24-byte tokens and never returns member tokens through an invite', async () => {
    const t = await trip();
    for (const token of [t.organiser, t.invite, ...t.members.map(m => m.member_token)]) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/); expect(Buffer.from(token, 'base64url').length).toBe(24);
    }
    expect(new Set([t.organiser, t.invite, ...t.members.map(m => m.member_token)]).size).toBe(5);
    const list = await api.joinByInvite(t.invite);
    expect(list).toHaveLength(3); expect(Object.keys(list[0]).sort()).toEqual(['display_name', 'status']);
    await expect(api.getMemberByToken('invalid-token')).rejects.toThrow('NotFound');
  });
  it('is deny-all for anon/authenticated, including RPCs, while service_role works', async () => {
    const t = await trip();
    const rows = await db.query<{ relname: string; relrowsecurity: boolean }>("select relname,relrowsecurity from pg_class where relnamespace='public'::regnamespace and relname in ('trips','members','private_inputs','options','events')");
    expect(rows.rows).toHaveLength(5); expect(rows.rows.every(row => row.relrowsecurity)).toBe(true);
    expect((await db.query("select * from pg_policies where schemaname='public'")).rows).toHaveLength(0);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`SET ROLE ${role}`);
      try {
        for (const table of ['trips', 'members', 'private_inputs', 'options', 'events']) {
          await expect(db.query(`select * from public.${table}`)).rejects.toThrow(/permission denied/);
        }
        await expect(store.call('joinByInvite', { invite_code: t.invite })).rejects.toThrow(/permission denied/);
      } finally { await db.exec('RESET ROLE'); }
    }
    await db.exec('SET ROLE service_role');
    try { expect(await api.joinByInvite(t.invite)).toHaveLength(3); } finally { await db.exec('RESET ROLE'); }
  });
  it('does not ready/publish until all active members confirm; edits invalidate publish', async () => {
    const t = await trip();
    await expect(api.confirmPrivate(t.members[0].member_token)).rejects.toThrow();
    for (const m of t.members) await api.submitPrivate(m.member_token, privateInput(45000));
    expect(await state(t.trip_id)).toBe('INTAKE');
    await expect(api.publish(t.organiser)).rejects.toThrow('NotReady');
    for (const m of t.members) await api.confirmPrivate(m.member_token);
    expect(await state(t.trip_id)).toBe('READY');
    await api.publish(t.organiser); expect(await state(t.trip_id)).toBe('PUBLISHED');
    const edited = await api.editPrivate(t.members[0].member_token, privateInput(35000));
    expect(edited).toEqual({ status: 'ANSWERED', version: 2 });
    expect(await state(t.trip_id)).toBe('INTAKE');
    await expect(api.computePlan(t.trip_id)).rejects.toThrow('NotReady');
    await expect(api.publish(t.organiser)).rejects.toThrow('NotReady');
    await api.confirmPrivate(t.members[0].member_token);
    expect(await state(t.trip_id)).toBe('READY');
  });
  it('defers missing amounts, prevents confirmation, and increments versions', async () => {
    const t = await trip(); const token = t.members[0].member_token;
    expect(await api.submitPrivate(token, { deal_breakers: [], ideal_day: null })).toEqual({ status: 'DEFERRED', version: 1 });
    await expect(api.confirmPrivate(token)).rejects.toThrow();
    expect(await api.submitPrivate(token, privateInput(45000))).toEqual({ status: 'ANSWERED', version: 2 });
    await api.confirmPrivate(token);
    expect(await api.submitPrivate(token, { ...privateInput(45000), deferred: true })).toEqual({ status: 'DEFERRED', version: 3 });
    await expect(api.confirmPrivate(token)).rejects.toThrow();
    await expect(api.editPrivate(token, { deal_breakers: [], ideal_day: null })).rejects.toThrow('InvalidInput');
  });
  it('respects the responder floor and handles dropped members', async () => {
    const t = await ready();
    await db.query("update public.members set status='DROPPED' where id=$1", [t.members[0].id]);
    expect(await state(t.trip_id)).toBe('INTAKE');
    await expect(api.computePlan(t.trip_id)).rejects.toThrow('NotReady');
    await expect(api.submitPrivate(t.members[0].member_token, privateInput(45000))).rejects.toThrow('IllegalTransition');
  });
  it('returns only safe organiser projections and only the token holder’s private view', async () => {
    const t = await ready();
    await db.query("insert into public.options(destination,title,per_person_inr,tags,notes,checked_on) values ('Goa','Sample fit',40000,'{hotel}','SAMPLE DATA',current_date),('Goa','Blocked',44000,'{dorm}','SAMPLE DATA',current_date)");
    const organiser = await api.getOrganiserStatus(t.organiser); const json = JSON.stringify(organiser);
    for (const forbidden of ['ceiling_inr', 'deal_breakers', 'ideal_day', 'member_token', '45000', '55000', '65000', 'Quiet beach']) expect(json).not.toContain(forbidden);
    expect(organiser.counts.confirmed).toBe(3);
    const plan = await api.computePlan(t.trip_id);
    expect(plan.group_max_inr).toBe(45000); expect(plan.options.map(o => o.title)).toEqual(['Sample fit']);
    const view = await api.getPrivateView(t.members[0].member_token);
    expect(view).toEqual({ my_ceiling: 45000, my_share: 40000, my_spare: 5000 });
    expect(await api.getPrivateView(t.members[1].member_token)).toEqual({ my_ceiling: 55000, my_share: 40000, my_spare: 15000 });
    await db.exec('DELETE FROM public.options');
    expect(await api.getPrivateView(t.members[0].member_token)).toEqual({ my_ceiling: 45000, my_share: 45000, my_spare: 0 });
    await api.getMemberByToken(t.members[0].member_token); await api.joinByInvite(t.invite); await api.publish(t.organiser);
    const events = (await db.query<{ type: string; payload: Record<string, unknown> }>('select type,payload from public.events')).rows;
    for (const type of ['createTrip', 'submitPrivate', 'confirmPrivate', 'getOrganiserStatus', 'computePlan', 'getPrivateView', 'getMemberByToken', 'joinByInvite', 'publish']) expect(events.some(e => e.type === type)).toBe(true);
    for (const event of events) {
      expect(event.payload).toEqual({});
      expect(JSON.stringify(event.payload)).not.toMatch(/ceiling|deal_breakers|member_token/);
      expect(Object.values(event.payload).filter(v => typeof v === 'number' && v > 1000)).toEqual([]);
    }
    await expect(db.query("insert into public.events(trip_id,type,payload) values ($1,'test','{\"ceiling_inr\":45000}')", [t.trip_id])).rejects.toThrow(/check constraint/);
    const storedTrip = (await db.query('select * from public.trips where id=$1', [t.trip_id])).rows[0];
    expect(JSON.stringify(storedTrip)).not.toContain('ceiling'); expect(JSON.stringify(storedTrip)).not.toContain('45000');
  });
  it('rolls back invalid creation and rejects malformed/private values without logging them', async () => {
    await expect(api.createTrip({ name: 'test', memberNames: ['valid', ''] })).rejects.toThrow('InvalidInput');
    expect((await db.query('select * from public.trips')).rows).toHaveLength(0);
    const t = await trip();
    for (const amount of [0, -1, 1.5, Infinity]) await expect(api.submitPrivate(t.members[0].member_token, privateInput(amount))).rejects.toThrow('InvalidInput');
    await expect(db.query("update public.trips set status='PUBLISHED' where id=$1", [t.trip_id])).rejects.toThrow('IllegalTransition');
  });
});

it('rejects a stale read-back and only confirms the current version', async () => {
  const t = await trip(); const token = t.members[0].member_token;
  await api.submitPrivate(token, privateInput(45000));
  await api.editPrivate(token, privateInput(35000));
  await expect(api.confirmPrivate(token, 1)).rejects.toThrow('StaleConfirmation');
  expect((await api.getMemberByToken(token)).status).toBe('ANSWERED');
  await api.confirmPrivate(token, 2);
  expect((await api.getMemberByToken(token)).status).toBe('CONFIRMED');
});
it('does not reissue a claimed member token to another holder of the group invite', async () => {
  const t = await trip(); const member = t.members[0];
  const args = { invite_code: t.invite, member_id: member.id };
  const first = await store.call<{ member_token: string }>('claimMember', args);
  expect(first.member_token).toBe(member.member_token);
  await expect(store.call('claimMember', args)).rejects.toThrow('AlreadyClaimed');
  expect(await store.call('claimMember', { ...args, proof: first.member_token })).toEqual(first);
  await api.submitPrivate(first.member_token, privateInput(45000));
  await expect(store.call('claimMember', { ...args, proof: 'wrong-browser' })).rejects.toThrow('AlreadyClaimed');
  const another = await trip();
  await expect(store.call('claimMember', { invite_code: another.invite, member_id: member.id })).rejects.toThrow('NotFound');
});

it('projects only an unattributed published aggregate, hides it during intake and after edits', async () => {
  const t = await trip();
  const group = () => store.call<Record<string, unknown>>('getGroupPlan', { invite_code: t.invite });
  expect(await group()).toMatchObject({ status: 'INTAKE', confirmed: 0, total: 3, previously_published: false });
  expect(await group()).not.toHaveProperty('group_max_inr');
  await expect(api.publish(t.organiser)).rejects.toThrow('NotReady');
  for (const [i, m] of t.members.entries()) {
    await api.submitPrivate(m.member_token, privateInput(45123 + i * 10000));
    await api.confirmPrivate(m.member_token);
  }
  expect(await group()).not.toHaveProperty('group_max_inr');
  await db.exec("insert into public.options(destination,title,per_person_inr,tags,checked_on) values ('Goa','Allowed',28000,'{hotel}',current_date),('Goa','Blocked',44000,'{dorm}',current_date)");
  await api.publish(t.organiser);
  const published = await group();
  expect(published.group_max_inr).toBe(45123);
  expect(published.options).toEqual([expect.objectContaining({ title: 'Allowed', per_person_inr: 28000 })]);
  const json = JSON.stringify(published);
  for (const value of ['55123', '65123', 'ceiling_inr', 'deal_breakers', 'display_name', 'member_token', 'Quiet beach', 'Blocked']) expect(json).not.toContain(value);
  await api.editPrivate(t.members[0].member_token, privateInput(35123));
  expect(await group()).toMatchObject({ status: 'INTAKE', confirmed: 2, previously_published: true });
  expect(await group()).not.toHaveProperty('group_max_inr');
  await api.confirmPrivate(t.members[0].member_token);
  expect(await group()).toMatchObject({ status: 'READY', previously_published: true });
  expect(await group()).not.toHaveProperty('options');
  await api.publish(t.organiser);
  expect((await group()).group_max_inr).toBe(35123);
});

it('creates a four-person M1 trip, enforces availability, builds a private-safe profile and never audits preferences', async () => {
  const t = await api.createTrip({name:'[test] M1 fixture',destination:'Goa',memberNames:['One','Two','Three','Four'],origin_city:'Delhi',date_window_start:'2026-12-01',date_window_end:'2026-12-20',trip_length_nights:3,destination_mode:'fixed'});
  const members=(await db.query<{member_token:string;id:string}>('select id,member_token from public.members where trip_id=$1 order by display_name',[t.trip_id])).rows;
  const organiser=t.organiser_link.split('/').pop()!;
  const answer={...privateInput(45123),available_dates:[{start:'2026-12-04',end:'2026-12-12'}],interests:['culture','food'] as ('culture'|'food')[],pace:2,room_pref:'own_room' as const,food_pref:'jain' as const,notes:'Private M1 sentinel'};
  expect((await api.submitPrivate(members[0].member_token,{...answer,available_dates:[]})).status).toBe('DEFERRED');
  await expect(api.confirmPrivate(members[0].member_token)).rejects.toThrow('IllegalTransition');
  await db.query("update public.members set status='ANSWERED' where id=$1",[members[0].id]);
  await expect(api.confirmPrivate(members[0].member_token)).rejects.toThrow('NotReady');
  await expect(api.submitPrivate(members[0].member_token,{...answer,available_dates:[{start:'2026-11-30',end:'2026-12-06'}]})).rejects.toThrow();
  await expect(api.submitPrivate(members[0].member_token,{...answer,available_dates:[{start:'2026-12-04',end:'2026-12-05'}]})).rejects.toThrow();
  await expect(api.getGroupProfile(t.trip_id)).rejects.toThrow('NotReady');
  for(const[i,member]of members.entries()){
    await api.submitPrivate(member.member_token,{...answer,ceiling_inr:45123+i*10000,pace:i+1,room_pref:i===0?'own_room':'share_ok'});
    await api.confirmPrivate(member.member_token);
  }
  const profile=await api.getGroupProfile(t.trip_id);
  expect(profile).toMatchObject({groupCeiling:45123,paceTarget:2.5,roomPlan:{totalRooms:3},foodConstraints:['jain'],dates:{everyoneAvailable:true}});
  const org=JSON.stringify(await api.getOrganiserStatus(organiser));
  for(const field of ['45123','55123','65123','75123','culture','jain','own_room','Private M1 sentinel','available_dates','interests','food_pref','pace'])expect(org).not.toContain(field);
  await api.publish(organiser);
  const group=JSON.stringify(await store.call('getGroupPlan',{invite_code:t.invite_link.split('/').pop()}));
  for(const field of ['jain','own_room','Private M1 sentinel','available_dates','interests','food_pref'])expect(group).not.toContain(field);
  expect((await db.query<{payload:unknown}>('select payload from public.events where trip_id=$1',[t.trip_id])).rows.every(e=>JSON.stringify(e.payload)==='{}')).toBe(true);
  const changed=await api.editPrivate(members[0].member_token,{...answer,notes:'Updated private note'});
  expect(changed.version).toBeGreaterThan(1);expect(await state(t.trip_id)).toBe('INTAKE');
  await expect(api.confirmPrivate(members[0].member_token,changed.version-1)).rejects.toThrow('StaleConfirmation');
});

it('keeps catalog tables and aggregate RPC deny-all for browser roles; URL upserts remain idempotent',async()=>{
 const destination=(await db.query<{id:string}>("insert into public.destinations(name,country,source,checked_on,notes) values ('Catalog test destination','India','curated',current_date,'verify') returning id")).rows[0];
 for(const role of ['anon','authenticated']){
  await db.exec(`SET ROLE ${role}`);
  try{for(const table of ['destinations','stays','pois','transport_bands'])await expect(db.query(`select * from public.${table}`)).rejects.toThrow(/permission denied/);
   await expect(db.query('select public.kaafila_catalog_overview()')).rejects.toThrow(/permission denied/);
  }finally{await db.exec('RESET ROLE');}
 }
 expect((await db.query("select * from pg_policies where tablename in ('destinations','stays','pois','transport_bands')")).rows).toHaveLength(0);
 const insert="insert into public.stays(destination_id,name,kind,price_per_night_inr,sleeps,rooms,url,source,checked_on) values ($1,'Sample Catalog Stay','hotel',$2,2,1,'https://example.invalid/catalog-test','sample',current_date) on conflict(url) do update set price_per_night_inr=EXCLUDED.price_per_night_inr";
 await db.query(insert,[destination.id,2000]);await db.query(insert,[destination.id,2500]);
 expect((await db.query('select * from public.stays where destination_id=$1',[destination.id])).rows).toHaveLength(1);
 await db.exec('SET ROLE service_role');
 try{const overview=(await db.query<{result:{name:string;stays:number;source_mix:Record<string,number>}[]}>('select public.kaafila_catalog_overview() result')).rows[0].result;
  expect(overview.find(r=>r.name==='Catalog test destination')).toMatchObject({stays:1,source_mix:{curated:1,sample:1}});
 }finally{await db.exec('RESET ROLE');}
 await db.query('delete from public.destinations where id=$1',[destination.id]);
});

it('catalog plans deny browser access, reject stale revisions, cache saves and isolate private shares',async()=>{
 const t=await ready();
 const d=(await db.query<{id:string}>("insert into public.destinations(name,country,source,checked_on) values('Plan test','India','sample',current_date) returning id")).rows[0];
 const command=async(action:string,args:Record<string,unknown>)=>(await db.query<{result:Record<string,unknown>}>('select public.kaafila_plan_command($1,$2::jsonb) result',[action,JSON.stringify(args)])).rows[0].result;
 const snapshot=await command('snapshot',{trip_id:t.trip_id});
 const candidate={destination_id:d.id,per_person_base_inr:11000,explanation_codes:['fits_all_budgets'],pricing:{accommodation:1000,common:10000},summary:{destination:'Plan test'},items:[{day:1,slot:'morning',kind:'note',ref_id:null,est_cost_inr:0,text:'limited data — explore locally'}]};
 const args={trip_id:t.trip_id,revision:snapshot.revision,inputs_hash:'test-hash',plans:[candidate]};
 expect(await command('save',args)).toEqual({cached:false});expect(await command('save',args)).toEqual({cached:true});
 const shared=await command('shared',{invite_code:t.invite});expect(JSON.stringify(shared)).not.toMatch(/ceiling|pricing|accommodation|45000|55000|65000/);
 const own=await command('private',{member_token:t.members[0].member_token});expect(JSON.stringify(own)).toContain('"spare":34000');
 await api.editPrivate(t.members[0].member_token,privateInput(35000));
 expect((await command('shared',{invite_code:t.invite})).plans).toEqual([]);await expect(command('save',args)).rejects.toThrow('StalePlan');
 for(const role of ['anon','authenticated']){await db.exec(`set role ${role}`);try{for(const table of ['plans','plan_items'])await expect(db.query(`select * from public.${table}`)).rejects.toThrow(/permission denied/);await expect(command('shared',{invite_code:t.invite})).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role');}}
 expect((await db.query<{payload:unknown}>("select payload from public.events where type like 'plans_%'")).rows.every(r=>JSON.stringify(r.payload)==='{}')).toBe(true);
 await db.query('delete from public.trips where id=$1',[t.trip_id]);await db.query('delete from public.destinations where id=$1',[d.id]);
});

async function reviewCall<T=Record<string,unknown>>(action:string,args:Record<string,unknown>):Promise<T>{return (await db.query<{result:T}>('select public.kaafila_review_command($1,$2::jsonb) result',[action,JSON.stringify(args)])).rows[0].result;}
async function planCall<T=Record<string,unknown>>(action:string,args:Record<string,unknown>):Promise<T>{return (await db.query<{result:T}>('select public.kaafila_plan_command($1,$2::jsonb) result',[action,JSON.stringify(args)])).rows[0].result;}
async function reviewFixture(){
 const t=await trip(['One','Two','Three','Four']);
 for(const m of t.members){await api.submitPrivate(m.member_token,privateInput(45000));await api.confirmPrivate(m.member_token);}
 const d=(await db.query<{id:string}>("insert into public.destinations(name,country,source,checked_on) values($1,'India','sample',current_date) returning id",['Review '+t.trip_id])).rows[0];
 const snap=await planCall('snapshot',{trip_id:t.trip_id});
 await planCall('save',{trip_id:t.trip_id,revision:snap.revision,inputs_hash:'review-test',plans:[0,1,2].map(i=>({destination_id:d.id,per_person_base_inr:11000+i*500,score:9-i,explanation_codes:['fits_all_budgets'],pricing:{accommodation:1000+i*500,common:10000},summary:{destination:'Test destination',dates:{start:'2026-12-04',end:'2026-12-07'},stays:[{id:d.id}]},items:[]}))});
 const plans=(await db.query<{id:string}>('select id from public.plans where trip_id=$1 order by position',[t.trip_id])).rows.map(p=>p.id);
 return {...t,plans,destination:d.id};
}
it('M4 validates complete rankings, keeps reasons private, vetoes a favourite and locks atomically',async()=>{
 const t=await reviewFixture(),order=[t.plans[2],t.plans[1],t.plans[0]],secret='PRIVATE REASON DO NOT EXPOSE';
 await expect(reviewCall('submit',{member_token:t.members[0].member_token,ranks:[t.plans[0]],vetoes:[]})).rejects.toThrow('InvalidRanking');
 for(const [i,m] of t.members.entries())await reviewCall('submit',{member_token:m.member_token,ranks:order,vetoes:i===0?[{plan_id:t.plans[2],reason_code:'other',reason_text:secret}]:[]});
 const shared=await planCall('shared',{invite_code:t.invite});const json=JSON.stringify(shared);expect(shared.ranked_count).toBe(4);expect(json).not.toMatch(/PRIVATE REASON|reason_code|reason_text|memberId|headroom|score|"ranks"/);
 for(const m of t.members)expect(json).not.toContain(m.id);
 expect(JSON.stringify(await reviewCall('own',{member_token:t.members[0].member_token}))).toContain(secret);
 expect(JSON.stringify(await reviewCall('own',{member_token:t.members[1].member_token}))).not.toContain(secret);
 const snap=await reviewCall('snapshot',{trip_id:t.trip_id});
 expect(await reviewCall('apply',{trip_id:t.trip_id,version:snap.version,revision:snap.revision,mode:'lock',winner_id:t.plans[1]})).toEqual({status:'LOCKED'});
 expect(await state(t.trip_id)).toBe('LOCKED');const locked=await planCall<{plans:{id:string}[]}>('shared',{invite_code:t.invite});expect(locked.plans.map(p=>p.id)).toEqual([t.plans[1]]);
 await expect(reviewCall('submit',{member_token:t.members[0].member_token,ranks:order,vetoes:[]})).rejects.toThrow('NotReady');
 await api.editPrivate(t.members[0].member_token,privateInput(35000));expect(await state(t.trip_id)).toBe('INTAKE');expect((await planCall('shared',{invite_code:t.invite})).plans).toEqual([]);
});
it('M4 prevents early lock in SQL, including missing/spoofed tokens; 24-hour override preserves actual ranked count',async()=>{
 const t=await reviewFixture();let snap=await reviewCall('snapshot',{trip_id:t.trip_id});
 const apply=()=>reviewCall('apply',{trip_id:t.trip_id,version:snap.version,revision:snap.revision,mode:'lock',winner_id:t.plans[0]});
 await expect(apply()).rejects.toThrow('TooEarly');await expect(reviewCall('apply',{trip_id:t.trip_id,version:snap.version,revision:snap.revision,mode:'lock',winner_id:t.plans[0],organiser_token:t.organiser})).rejects.toThrow('TooEarly');
 await db.query("update public.trips set review_started_at=now()-interval '24 hours' where id=$1",[t.trip_id]);snap=await reviewCall('snapshot',{trip_id:t.trip_id});
 await expect(apply()).rejects.toThrow('TooEarly');
 await reviewCall('apply',{trip_id:t.trip_id,version:snap.version,revision:snap.revision,mode:'lock',winner_id:t.plans[0],organiser_token:t.organiser});
 expect(await state(t.trip_id)).toBe('LOCKED');expect((await planCall('shared',{invite_code:t.invite})).ranked_count).toBe(0);
});
it('M4 invalidates stale lock decisions and all-vetoed candidates, collecting destination/stay exclusions without reasons',async()=>{
 const t=await reviewFixture(),before=await reviewCall('snapshot',{trip_id:t.trip_id});
 await reviewCall('submit',{member_token:t.members[0].member_token,ranks:t.plans,vetoes:t.plans.map(plan_id=>({plan_id,reason_code:'other',reason_text:'SECRET VETO REASON'}))});
 await expect(reviewCall('apply',{trip_id:t.trip_id,version:before.version,revision:before.revision,mode:'regenerate'})).rejects.toThrow('StaleReview');
 const snap=await reviewCall('snapshot',{trip_id:t.trip_id});await reviewCall('apply',{trip_id:t.trip_id,version:snap.version,revision:snap.revision,mode:'regenerate'});
 const replacement=await planCall<{trip:{excluded_destination_ids:string[];excluded_stay_ids:string[]}}>('snapshot',{trip_id:t.trip_id});expect(replacement.trip.excluded_destination_ids).toContain(t.destination);expect(replacement.trip.excluded_stay_ids).toContain(t.destination);
 const shared=await planCall('shared',{invite_code:t.invite});expect(shared.finding_options).toBe(true);expect(shared.plans).toEqual([]);expect(JSON.stringify(shared)).not.toContain('SECRET VETO REASON');
});
it('M4 reactions are anonymous aggregates, scoped to the invite, and all new tables/RPCs deny browser roles',async()=>{
 const t=await reviewFixture();await reviewCall('react',{invite_code:t.invite,plan_id:t.plans[0],kind:'👍'});await reviewCall('react',{invite_code:t.invite,plan_id:t.plans[0],kind:'👍'});
 const rows=await db.query<{kind:string;count:number}>('select kind,count from public.plan_reactions where plan_id=$1',[t.plans[0]]);expect(rows.rows).toEqual([{kind:'👍',count:2}]);
 const other=await trip();await expect(reviewCall('react',{invite_code:other.invite,plan_id:t.plans[0],kind:'👍'})).rejects.toThrow();
 for(const role of ['anon','authenticated']){await db.exec(`set role ${role}`);try{for(const table of ['plan_votes','plan_vetoes','plan_reactions'])await expect(db.query(`select * from public.${table}`)).rejects.toThrow(/permission denied/);await expect(reviewCall('snapshot',{trip_id:t.trip_id})).rejects.toThrow(/permission denied/);}finally{await db.exec('reset role');}}
 expect((await db.query<{payload:unknown}>("select payload from public.events where type like 'review_%'")).rows.every(r=>JSON.stringify(r.payload)==='{}')).toBe(true);
});
