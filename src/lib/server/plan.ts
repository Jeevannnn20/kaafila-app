import 'server-only';
import type { Plan, PlanSnapshot } from './types.ts';
export class NotReady extends Error {
  constructor() { super('NotReady'); this.name = 'NotReady'; }
}
// Pure policy function: no IO or audit side effects. The computePlan loader logs.
export function computePlanPure({ trip, members, options }: PlanSnapshot): Plan {
  const active = members.filter(member => member.status !== 'DROPPED');
  if (!Number.isInteger(trip.min_responders) || trip.min_responders < 1 || active.length < trip.min_responders || active.some(
    member => member.status !== 'CONFIRMED' || !Number.isInteger(member.ceiling_inr) || (member.ceiling_inr ?? 0) <= 0,
  )) throw new NotReady();
  const groupMax = Math.min(...active.map(member => member.ceiling_inr!));
  const blocked = new Set(active.flatMap(member => member.deal_breakers));
  const fitting = options.filter(option =>
    (!trip.destination || option.destination.toLowerCase() === trip.destination.toLowerCase()) &&
    Number.isInteger(option.per_person_inr) && option.per_person_inr > 0 && option.per_person_inr <= groupMax &&
    !option.tags.some(tag => blocked.has(tag)),
  ).sort((a, b) => b.per_person_inr - a.per_person_inr || a.id.localeCompare(b.id));
  return { group_max_inr: groupMax, options: fitting };
}

// Recompute spare rather than trusting a provider/database's arithmetic.
export function privateViewPure(ceiling: number, share: number) {
  if (!Number.isSafeInteger(ceiling) || !Number.isSafeInteger(share) || ceiling <= 0 || share <= 0 || share > ceiling) {
    throw new Error('InvalidShare');
  }
  return { my_ceiling: ceiling, my_share: share, my_spare: ceiling - share };
}
