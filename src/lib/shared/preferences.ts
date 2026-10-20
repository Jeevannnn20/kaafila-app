export const interests = ['beach', 'food', 'nightlife', 'nature', 'culture', 'adventure', 'shopping', 'wellness'] as const;
export type Interest = typeof interests[number];
export type RoomPreference = 'share_ok' | 'own_room';
export type FoodPreference = 'veg' | 'jain' | 'non_veg' | 'no_pref';
export interface DateRange { start: string; end: string }
export interface TripWindow { start: string | null; end: string | null; nights: number | null }
export function dateDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('InvalidDate');
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error('InvalidDate');
  return time / 86400000;
}
export function validRanges(ranges: DateRange[], window?: TripWindow): boolean {
  try {
    return Array.isArray(ranges) && ranges.every(range => {
      const start = dateDay(range.start), end = dateDay(range.end);
      return end > start && (!window?.start || start >= dateDay(window.start)) &&
        (!window?.end || end <= dateDay(window.end)) && (!window?.nights || end - start >= window.nights);
    });
  } catch { return false; }
}
export const roomLabels = { share_ok: 'Happy to share', own_room: 'My own room' } as const;
export const foodLabels = { veg: 'Vegetarian', jain: 'Jain', non_veg: 'Non-vegetarian', no_pref: 'No preference' } as const;
export const paceLabels = ['Chill', 'Easy', 'Balanced', 'Busy', 'Packed'] as const;
// Storage uses a flat date[]: [start, end, start, end, ...]. End is the day you can return.
export function datePairs(dates: string[]): DateRange[] {
  if (dates.length % 2) throw new Error('InvalidDatePairs');
  return dates.flatMap((start, i) => i % 2 ? [] : [{ start, end: dates[i + 1] }]);
}
