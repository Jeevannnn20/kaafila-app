import assert from 'node:assert/strict';
import { createTrip, submitPrivate, confirmPrivate, getGroupProfile, getOrganiserStatus, publish } from '../src/lib/server/data.ts';
import { createServerClient, createCommandStore } from '../src/lib/server/supabase.ts';
import { privateDateConflicts } from '../src/lib/engine/preferences.ts';
import type { GroupPlan } from '../src/lib/server/types.ts';
const client = createServerClient();
let id: string | undefined;
try {
  const trip = await createTrip({ name: '[test] M1 live preference check', destination: 'Goa', origin_city: 'Delhi', date_window_start: '2026-12-01', date_window_end: '2026-12-20', trip_length_nights: 3, memberNames: ['Fixture A','Fixture B','Fixture C','Fixture D'] });
  id = trip.trip_id;
  const { data: members, error } = await client.from('members').select('member_token').eq('trip_id', id).order('created_at').order('id');
  if (error || members?.length !== 4) throw new Error('Could not load synthetic members.');
  for (const [i, member] of members.entries()) {
    const answer = await submitPrivate(member.member_token, { ceiling_inr: 45123+i*10000, deal_breakers: ['dorm'], ideal_day: 'Synthetic private day', available_dates: [{ start: i===3 ? '2026-12-16' : '2026-12-04', end: i===3 ? '2026-12-20' : '2026-12-12' }], interests: ['food','culture'], pace: i+1, room_pref: i===0 ? 'own_room' : 'share_ok', food_pref: i===1 ? 'jain' : 'no_pref', notes: 'Private preference sentinel' });
    await confirmPrivate(member.member_token, answer.version);
  }
  const profile = await getGroupProfile(id);
  assert.equal(profile.groupCeiling,45123); assert.equal(profile.paceTarget,2.5);
  assert.equal(profile.roomPlan.totalRooms,3); assert.equal(profile.dates.maxParticipants,3);
  assert.equal(profile.dates.everyoneAvailable,false);
  assert(privateDateConflicts(profile.dates,[{ start:'2026-12-16',end:'2026-12-20' }],3).every(r=>!r.can_attend));
  const organiser = trip.organiser_link.split('/').pop()!;
  const safe = JSON.stringify(await getOrganiserStatus(organiser));
  await publish(organiser);
  const group = await createCommandStore().call<GroupPlan>('getGroupPlan',{invite_code:trip.invite_link.split('/').pop()});
  for (const value of ['45123','55123','65123','75123','Private preference sentinel','Synthetic private day','available_dates','interests','room_pref','food_pref']) assert(!safe.includes(value));
  for (const value of ['Private preference sentinel','Synthetic private day','available_dates','interests','room_pref','food_pref']) assert(!JSON.stringify(group).includes(value));
  const { data: events, error: eventError } = await client.from('events').select('payload').eq('trip_id',id);
  if (eventError) throw new Error('Could not verify audit records.');
  assert(events.every(e=>JSON.stringify(e.payload)==='{}'));
  console.log('Four-person M1 GroupProfile OK: aggregate-only profile, maximum-attendance dates, private conflict flag, median pace, room math and empty audit payloads.');
} finally {
  if (id) {
    const { error } = await client.from('trips').delete().eq('id',id);
    if (error) throw new Error('Could not clean up the synthetic M1 trip.');
    console.log('Synthetic M1 trip cleaned up.');
  }
}
