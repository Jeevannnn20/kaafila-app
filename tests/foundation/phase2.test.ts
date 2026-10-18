import { expect, it } from 'vitest';
import { analyticsProperties } from '../../src/lib/client/analytics';
import { combineIdealDay, splitIdealDay, dealBreakers, validBudget } from '../../src/lib/shared/intake';
it('maps the six requested chips to exact option tags', () => {
  expect(dealBreakers.map(d => d.tag)).toEqual(['dorm', 'red-eye', 'early-start', 'long-drive', 'nightlife', 'quiet']);
});
it('stores extra notes in ideal_day without another schema field', () => {
  const combined = combineIdealDay('Beach and a slow breakfast', 'No seafood');
  expect(combined).toBe('Beach and a slow breakfast\nAlso: No seafood');
  expect(splitIdealDay(combined)).toEqual({ day: 'Beach and a slow breakfast', extra: 'No seafood' });
  expect(splitIdealDay(combineIdealDay('', 'No seafood'))).toEqual({ day: '', extra: 'No seafood' });
  expect(validBudget(999)).toBe(false); expect(validBudget(1000)).toBe(true); expect(validBudget(1000.5)).toBe(false);
});
it('analytics strips amounts, preferences, tokens and token-bearing URL/referrer properties', () => {
  expect(analyticsProperties({ distinct_id: 'random-sdk-id', ceiling_inr: 45123, deal_breakers: ['dorm'],
    token: 'private-token', $current_url: '/m/private-token', $referrer: '/o/organiser-token', $lib: 'web' }))
    .toEqual({ distinct_id: 'random-sdk-id', $lib: 'web' });
});
