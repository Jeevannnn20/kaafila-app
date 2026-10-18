// SAMPLE DATA ONLY: these are not live quotes or availability.
import { pathToFileURL } from 'node:url';
import { createServerClient } from '../src/lib/server/supabase.ts';
export function sampleOptions(today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) {
  const rows: [string, string, number, string[]][] = [
    ['Goa', 'Sample dorm stay', 9000, ['dorm', 'beach']],
    ['Goa', 'Sample quiet guesthouse', 12500, ['guesthouse', 'quiet']],
    ['Goa', 'Sample beach hotel', 14500, ['hotel', 'beach']],
    ['Goa', 'Sample nightlife hotel', 18000, ['hotel', 'nightlife']],
    ['Goa', 'Sample quiet hotel', 22000, ['hotel', 'quiet']],
    ['Goa', 'Sample beach resort', 28000, ['resort', 'beach', 'quiet']],
    ['Da Nang', 'Sample dorm stay', 28000, ['dorm', 'nightlife']],
    ['Da Nang', 'Sample quiet guesthouse', 34000, ['guesthouse', 'quiet']],
    ['Da Nang', 'Sample city hotel', 39000, ['hotel', 'nightlife']],
    ['Da Nang', 'Sample beach hotel', 45000, ['hotel', 'beach']],
    ['Da Nang', 'Sample quiet hotel', 50000, ['hotel', 'quiet']],
    ['Da Nang', 'Sample beach resort', 55000, ['resort', 'beach', 'quiet']],
  ];
  return rows.map(([destination, title, per_person_inr, tags], i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    destination, title, per_person_inr, tags, checked_on: today,
    notes: 'SAMPLE DATA — illustrative INR per-person planning amount; not a live quote, availability or booking offer.',
  }));
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { error } = await createServerClient().from('options').upsert(sampleOptions(), { onConflict: 'id' });
  if (error) { console.error('Sample option seed failed; verify the migration and server credentials.'); process.exitCode = 1; }
  else console.log('Seeded 12 clearly labelled sample options: 6 Goa, 6 Da Nang.');
}
