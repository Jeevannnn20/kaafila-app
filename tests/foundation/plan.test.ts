import { describe, expect, it } from 'vitest';
import { createDataLayer } from '../../src/lib/server/data.ts';
import { computePlanPure, NotReady, privateViewPure } from '../../src/lib/server/plan.ts';
import { assertMemberTransition, assertTripTransition, IllegalTransition } from '../../src/lib/server/state.ts';
import type { MemberStatus, Option, PlanSnapshot } from '../../src/lib/server/types.ts';
const option = (id: string, price: number, tags: string[] = [], destination = 'Goa'): Option => ({
  id, destination, title: 'Sample', per_person_inr: price, tags, notes: 'SAMPLE DATA', checked_on: '2026-10-18',
});
const snapshot = (): PlanSnapshot => ({ trip: { destination: 'Goa', min_responders: 3 },
  members: [55000, 45000, 65000].map(ceiling_inr => ({ status: 'CONFIRMED', ceiling_inr, deal_breakers: [] })),
  options: [option('cheap', 14000), option('best', 44000), option('too-much', 46000), option('elsewhere', 40000, [], 'Da Nang')],
});
describe('pure plan policy', () => {
  it('uses the minimum and ranks fitting prices descending without member data', () => {
    const data = snapshot(); const original = structuredClone(data); const result = computePlanPure(data);
    expect(result.group_max_inr).toBe(45000);
    expect(result.options.map(o => o.id)).toEqual(['best', 'cheap']);
    expect(Object.keys(result)).toEqual(['group_max_inr', 'options']);
    expect(data).toEqual(original);
  });
  it('excludes tags from every participating member and ignores dropped members', () => {
    const data = snapshot(); data.members[1].deal_breakers = ['dorm'];
    data.members[2].deal_breakers = ['nightlife'];
    data.members.push({ status: 'DROPPED', ceiling_inr: 1, deal_breakers: ['hotel'] });
    data.options = [option('dorm', 12000, ['dorm']), option('party', 22000, ['nightlife']), option('quiet', 30000, ['hotel', 'quiet'])];
    expect(computePlanPure(data).options.map(o => o.id)).toEqual(['quiet']);
  });
  it.each<MemberStatus>(['ANSWERED', 'DEFERRED', 'INVITED'])('throws NotReady for %s', status => {
    const data = snapshot(); data.members[1].status = status;
    expect(() => computePlanPure(data)).toThrow(NotReady);
  });
  it('requires the responder floor, nonempty membership, and a positive confirmed amount', () => {
    const data = snapshot(); data.members.pop(); expect(() => computePlanPure(data)).toThrow(NotReady);
    data.members = []; expect(() => computePlanPure(data)).toThrow(NotReady);
    const invalid = snapshot(); invalid.members[1].ceiling_inr = null;
    expect(() => computePlanPure(invalid)).toThrow(NotReady);
  });
  it('permits any destination when none is set; returns no fits without inventing options', () => {
    const data = snapshot(); data.trip.destination = null;
    expect(computePlanPure(data).options.map(o => o.id)).toEqual(['best', 'elsewhere', 'cheap']);
    data.options = []; expect(computePlanPure(data).options).toEqual([]);
  });
});
it('has explicit member and trip transitions; edits require new confirmation', () => {
  expect(() => assertMemberTransition('CONFIRMED', 'ANSWERED')).not.toThrow();
  expect(() => assertMemberTransition('INVITED', 'CONFIRMED')).toThrow(IllegalTransition);
  expect(() => assertMemberTransition('DROPPED', 'ANSWERED')).toThrow(IllegalTransition);
  expect(() => assertTripTransition('INTAKE', 'PUBLISHED')).toThrow(IllegalTransition);
  expect(() => assertTripTransition('READY', 'PUBLISHED')).not.toThrow();
  expect(() => assertTripTransition('PUBLISHED', 'INTAKE')).not.toThrow();
});

it('calculates private spare and refuses a share over that member’s ceiling', () => {
  expect(privateViewPure(55000, 40000)).toEqual({ my_ceiling: 55000, my_share: 40000, my_spare: 15000 });
  expect(privateViewPure(40000, 40000).my_spare).toBe(0);
  expect(() => privateViewPure(40000, 40001)).toThrow('InvalidShare');
  expect(() => privateViewPure(40000, -1)).toThrow('InvalidShare');
});

it('getPrivateView rejects an impossible share and recomputes spare at the server boundary', async () => {
  let share = 40001;
  const api = createDataLayer({ async call<T>() { return { my_ceiling: 40000, my_share: share, my_spare: -999 } as T; } }, 'http://localhost:3000');
  await expect(api.getPrivateView('synthetic-member')).rejects.toThrow('InvalidShare');
  share = 28000;
  expect(await api.getPrivateView('synthetic-member')).toEqual({ my_ceiling: 40000, my_share: 28000, my_spare: 12000 });
});
