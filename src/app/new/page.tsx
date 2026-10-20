import { Suspense } from 'react';
import { connection } from 'next/server';
import { Shell } from '@/components/shell';
import { NewTripForm } from '@/components/new-trip-form';
import { getDestinationNames } from '@/lib/server/catalog';
async function CatalogForm() {
  await connection();
  const destinations=await getDestinationNames();
  return <NewTripForm destinations={destinations}/>;
}
export default function NewTrip() { return <Shell><p className="eyebrow">The first little step</p><h1>Who’s coming along?</h1><p className="lede">Set the scene. Everyone’s budget stays between them and Kaafila.</p><Suspense fallback={<p role="status">Loading destinations…</p>}><CatalogForm/></Suspense></Shell>; }
