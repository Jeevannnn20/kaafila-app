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
