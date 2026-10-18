import { expect, it } from 'vitest';
import { sampleOptions } from '../../scripts/seed-options.ts';
it('provides six sample options for each destination, dated and safe to rerun', () => {
  const options = sampleOptions('2026-10-18');
  expect(options).toHaveLength(12);
  for (const destination of ['Goa', 'Da Nang']) expect(options.filter(o => o.destination === destination)).toHaveLength(6);
  expect(new Set(options.map(o => o.id)).size).toBe(12);
  expect(options.every(o => o.checked_on === '2026-10-18' && o.notes.includes('SAMPLE DATA') && o.tags.length && o.per_person_inr > 0)).toBe(true);
  expect(sampleOptions('2026-10-18')).toEqual(options);
});
