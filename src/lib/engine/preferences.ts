import 'server-only';
import { dateDay, interests, validRanges } from '../shared/preferences.ts';
import type { DateRange, FoodPreference, Interest, RoomPreference } from '../shared/preferences.ts';
export interface PreferenceMember {
  ceiling_inr: number; available_dates: DateRange[]; interests: Interest[];
  pace: number; room_pref: RoomPreference; food_pref: FoodPreference;
}
export interface DateOverlap { ranges: DateRange[]; maxParticipants: number; everyoneAvailable: boolean }
export interface GroupProfile {
  dates: DateOverlap; groupCeiling: number; interestVector: Record<Interest, number>;
  paceTarget: number; roomPlan: { ownRooms: number; sharedRooms: number; totalRooms: number };
  foodConstraints: Exclude<FoodPreference, 'no_pref'>[];
}
const iso = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10);
function merged(ranges: DateRange[]) {
  if (!validRanges(ranges)) throw new Error('InvalidAvailability');
  const result: { start: number; end: number }[] = [];
  for (const range of ranges.map(r => ({ start: dateDay(r.start), end: dateDay(r.end) })).sort((a,b) => a.start-b.start)) {
    const last = result.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else result.push({ ...range });
  }
  return result;
}
// Sweep valid departure intervals. Output windows allow any stay of tripLength nights inside them.
// Members are counted once even when their own ranges overlap. No identities leave this function.
export function overlapDates(members: { available_dates: DateRange[] }[], tripLength: number): DateOverlap {
  if (!Number.isInteger(tripLength) || tripLength < 1) throw new Error('InvalidTripLength');
  const events = new Map<number, number>();
  for (const member of members) for (const range of merged(member.available_dates)) {
    if (range.end-range.start < tripLength) continue;
    events.set(range.start, (events.get(range.start) || 0) + 1);
    const stop = range.end-tripLength+1;
    events.set(stop, (events.get(stop) || 0) - 1);
  }
  const points = [...events.keys()].sort((a,b) => a-b);
  let count = 0, max = 0; let ranges: DateRange[] = [];
  for (let i=0; i<points.length-1; i++) {
    count += events.get(points[i])!;
    if (count <= 0) continue;
    if (count > max) { max=count; ranges=[]; }
    if (count === max) ranges.push({ start: iso(points[i]), end: iso(points[i+1]-1+tripLength) });
  }
  return { ranges, maxParticipants: max, everyoneAvailable: members.length > 0 && max === members.length };
}
// Call only with the authenticated traveller's availability; the result contains only their own flags.
export function privateDateConflicts(dates: DateOverlap, own: DateRange[], nights: number) {
  const ranges = merged(own);
  return dates.ranges.map(range => ({ ...range, can_attend: ranges.some(r =>
    Math.max(r.start, dateDay(range.start)) <= Math.min(r.end-nights, dateDay(range.end)-nights)) }));
}
export function median(values: number[]) {
  if (!values.length || values.some(v => !Number.isInteger(v) || v < 1 || v > 5)) throw new Error('InvalidPace');
  const sorted = [...values].sort((a,b) => a-b), middle=Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2;
}
export function buildGroupProfile(members: PreferenceMember[], nights: number): GroupProfile {
  if (!members.length || members.some(m => !Number.isInteger(m.ceiling_inr) || m.ceiling_inr <= 0 ||
    !['share_ok','own_room'].includes(m.room_pref) || !['veg','jain','non_veg','no_pref'].includes(m.food_pref) ||
    m.interests.length>4 || new Set(m.interests).size !== m.interests.length || m.interests.some(i => !interests.includes(i)))) throw new Error('InvalidPreferences');
  const vector = Object.fromEntries(interests.map(i => [i, 0])) as Record<Interest, number>;
  for (const member of members) for (const interest of member.interests) vector[interest]++;
  const total = Object.values(vector).reduce((a,b) => a+b, 0);
  if (total) for (const interest of interests) vector[interest] /= total;
  const ownRooms = members.filter(m => m.room_pref === 'own_room').length;
  const sharedRooms = Math.ceil((members.length-ownRooms)/2);
  return {
    dates: overlapDates(members, nights), groupCeiling: Math.min(...members.map(m => m.ceiling_inr)),
    interestVector: vector, paceTarget: median(members.map(m => m.pace)),
    roomPlan: { ownRooms, sharedRooms, totalRooms: ownRooms+sharedRooms },
    foodConstraints: [...new Set(members.map(m => m.food_pref).filter((f): f is Exclude<FoodPreference,'no_pref'> => f !== 'no_pref'))].sort(),
  };
}
