export const dealBreakers = [
  { label: 'Hostel dorms', tag: 'dorm', readback: 'No hostel dorms' },
  { label: 'Red-eye flights', tag: 'red-eye', readback: 'No red-eye flights' },
  { label: 'Early starts', tag: 'early-start', readback: 'No early starts' },
  { label: 'Long drives', tag: 'long-drive', readback: 'No long drives' },
  { label: 'Party-heavy', tag: 'nightlife', readback: 'Not party-heavy' },
  { label: 'Too quiet', tag: 'quiet', readback: 'Not too quiet' },
] as const;
export const formatINR = (amount: number) => `₹${new Intl.NumberFormat('en-IN').format(amount)}`;
export function combineIdealDay(day: string, extra: string) {
  return [day.trim(), extra.trim() ? `Also: ${extra.trim()}` : ''].filter(Boolean).join('\n') || null;
}
export function splitIdealDay(value: string | null) {
  const text = value || ''; const index = text.lastIndexOf('\nAlso: ');
  if (index >= 0) return { day: text.slice(0, index), extra: text.slice(index + 7) };
  if (text.startsWith('Also: ')) return { day: '', extra: text.slice(6) };
  return { day: text, extra: '' };
}
export function validBudget(value: number) { return Number.isInteger(value) && value >= 1000 && value <= 2147483647; }
export const statusLabels: Record<string, string> = {
  INVITED: 'Waiting', ANSWERED: 'Answered — needs to confirm', CONFIRMED: 'Confirmed',
  DEFERRED: 'Skipped the budget', DROPPED: 'No longer joining',
};
