// Live smoke test: creates only a synthetic trip, then deletes that exact trip.
// Does not print tokens, private answers, database rows, or raw database errors.
import assert from 'node:assert/strict';
import { createServerClient } from '../src/lib/server/supabase.ts';
import { createDataLayer } from '../src/lib/server/data.ts';
import { createCommandStore } from '../src/lib/server/supabase.ts';
import { NotReady } from '../src/lib/server/plan.ts';
const client = createServerClient();
const api = createDataLayer(createCommandStore(), process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000');
let tripID: string | undefined;
try {
  const trip = await api.createTrip({ name: '[test] Synthetic foundation smoke test', destination: 'Goa', memberNames: ['Synthetic One', 'Synthetic Two', 'Synthetic Three'] });
  tripID = trip.trip_id;
  const organiser = new URL(trip.organiser_link).pathname.split('/').pop()!;
  const invite = new URL(trip.invite_link).pathname.split('/').pop()!;
  const { data: members, error } = await client.from('members').select('id,member_token').eq('trip_id', tripID).order('display_name');
  assert.ifError(error); assert.equal(members?.length, 3);
  for (const [i, member] of members!.entries()) {
    await api.submitPrivate(member.member_token, { ceiling_inr: 45000 + i * 10000, deal_breakers: ['dorm'], ideal_day: 'Synthetic private answer' });
  }
  await assert.rejects(api.publish(organiser), NotReady);
  for (const member of members!) await api.confirmPrivate(member.member_token);
  const plan = await api.computePlan(tripID);
  assert.equal(plan.group_max_inr, 45000);
  assert(plan.options.length > 0);
  assert(plan.options.every(o => o.destination === 'Goa' && o.per_person_inr <= 45000 && !o.tags.includes('dorm')));
  const overview = await api.getOrganiserStatus(organiser);
  assert.equal(overview.counts.confirmed, 3);
  const json = JSON.stringify(overview);
  for (const hidden of ['ceiling_inr', 'deal_breakers', 'ideal_day', 'member_token', '45000', '55000', '65000', 'Synthetic private answer']) assert(!json.includes(hidden));
  const view = await api.getPrivateView(members![0].member_token);
  assert.equal(view.my_ceiling, 45000); assert.equal(view.my_share, plan.options[0].per_person_inr);
  assert.equal(view.my_spare, view.my_ceiling - view.my_share);
  await api.getMemberByToken(members![0].member_token); await api.joinByInvite(invite);
  await api.publish(organiser);
  await api.editPrivate(members![0].member_token, { ceiling_inr: 35000, deal_breakers: ['dorm'], ideal_day: null });
  await assert.rejects(api.publish(organiser), NotReady);
  await api.confirmPrivate(members![0].member_token);
  const { data: events, error: eventError } = await client.from('events').select('type,payload').eq('trip_id', tripID);
  assert.ifError(eventError); assert(events && events.length > 0);
  assert(events.every(event => JSON.stringify(event.payload) === '{}'));
} catch {
  console.error('Live foundation smoke test FAILED; no private values were printed.');
  process.exitCode = 1;
} finally {
  if (tripID) {
    const { error } = await client.from('trips').delete().eq('id', tripID);
    if (error) { console.error('Synthetic smoke-test cleanup failed.'); process.exitCode = 1; }
  }
}
if (!process.exitCode) console.log('Live foundation smoke test OK; synthetic trip cleaned up.');
