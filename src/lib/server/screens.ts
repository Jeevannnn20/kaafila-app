import 'server-only';
import { createCommandStore, createServerClient } from './supabase';
import { getMemberByToken, getOrganiserStatus, getPrivateView, joinByInvite } from './data';
import type { GroupPlan, MemberStatus, PrivateInput, TripStatus } from './types';
export class InvalidLink extends Error { constructor() { super('InvalidLink'); } }
export function checkToken(token: string) { if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new InvalidLink(); }
function failure(error: unknown) { if (error) throw new Error('Unable to load this trip. Please try again.'); }
export async function organiserScreen(token: string) {
  checkToken(token); const client = createServerClient();
  // Deliberately no private_inputs query, join, or wildcard selection here.
  const { data: trip, error } = await client.from('trips').select('name,invite_code,status').eq('organiser_token', token).maybeSingle();
  failure(error); if (!trip) throw new InvalidLink();
  const overview = await getOrganiserStatus(token);
  return { name: trip.name as string, status: trip.status as TripStatus,
    inviteURL: new URL(`/j/${trip.invite_code}`, process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').href,
    groupURL: new URL(`/g/${trip.invite_code}`, process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').href,
    members: overview.members, counts: overview.counts };
}
export async function joinScreen(code: string) {
  checkToken(code); const client = createServerClient();
  const { data: trip, error } = await client.from('trips').select('id,name').eq('invite_code', code).maybeSingle();
  failure(error); if (!trip) throw new InvalidLink();
  await joinByInvite(code);
  const { data: members, error: memberError } = await client.from('members').select('id,display_name,status').eq('trip_id', trip.id).order('created_at').order('id');
  failure(memberError);
  return { name: trip.name as string, members: (members || []) as { id: string; display_name: string; status: MemberStatus }[] };
}
export async function memberLinkForInvite(code: string, memberID: string, proof?: string) {
  checkToken(code);
  if (!/^[0-9a-f-]{36}$/i.test(memberID)) throw new InvalidLink();
  const result = await createCommandStore().call<{ member_token: string }>('claimMember', {
    invite_code: code, member_id: memberID, proof,
  });
  return { path: `/m/${result.member_token}`, token: result.member_token };
}

export interface OwnAnswer extends PrivateInput { version: number }
export async function memberScreen(token: string) {
  checkToken(token);
  let member;
  try { member = await getMemberByToken(token); } catch (error) {
    if (error instanceof Error && error.message === 'NotFound') throw new InvalidLink(); throw error;
  }
  if (member.status === 'DROPPED') throw new InvalidLink();
  const { data: input, error } = await createServerClient().from('private_inputs')
    .select('ceiling_inr,deal_breakers,ideal_day,version').eq('member_id', member.id).maybeSingle();
  failure(error);
  const client = createServerClient();
  const { data: trip, error: tripError } = await client.from('trips').select('status,invite_code').eq('id', member.trip_id).single();
  failure(tripError);
  let privateView = null; let hasOptions = false;
  if (trip?.status === 'PUBLISHED' && member.status === 'CONFIRMED') {
    try {
      privateView = await getPrivateView(token);
      // Only the boolean reaches this private client component, never the group ceiling.
      const group = await groupScreen(trip.invite_code);
      if (group.status !== 'PUBLISHED') privateView = null;
      else hasOptions = Boolean(group.options?.length);
    } catch (error) { if (!(error instanceof Error && error.message === 'NotReady')) throw error; }
  }
  return { name: member.display_name, status: member.status, input: input as OwnAnswer | null, privateView, hasOptions };
}

export async function groupScreen(code: string): Promise<GroupPlan> {
  checkToken(code);
  try { return await createCommandStore().call<GroupPlan>('getGroupPlan', { invite_code: code }); }
  catch (error) { if (error instanceof Error && error.message === 'NotFound') throw new InvalidLink(); throw error; }
}
