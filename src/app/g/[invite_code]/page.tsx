import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Shell } from '@/components/shell';
import { AutoRefresh } from '@/components/board-controls';
import { groupScreen, InvalidLink } from '@/lib/server/screens';
import { formatINR } from '@/lib/shared/intake';
async function Group({ params }: { params: Promise<{ invite_code: string }> }) {
  await connection(); const { invite_code } = await params;
  let trip;
  try { trip = await groupScreen(invite_code); } catch (error) { if (error instanceof InvalidLink) notFound(); throw error; }
  return <Shell><p className="eyebrow">One plan, together</p><h1>{trip.name}</h1>
    {trip.status === 'PUBLISHED' ? <>
      <p className="group-maximum">This group can do up to <strong>{formatINR(trip.group_max_inr!)} per person.</strong></p><p className="lede">Inside everyone’s range.</p>
      {trip.options?.length ? <section aria-label="Fitting options" className="option-list">{trip.options.map(option => <article className="option-card" key={option.id}><h2>{option.title}</h2><p className="option-price">{formatINR(option.per_person_inr)} <span>per person</span></p><ul className="plan-tags" aria-label="Option features">{option.tags.map(tag => <li key={tag}>{tag}</li>)}</ul><p className="helper">Sample price · checked {option.checked_on}</p></article>)}</section> : <p className="plan-notice" role="status">Nothing fits everyone yet — we’re looking for cheaper dates or places.</p>}
    </> : <p className="lede" role="status" aria-live="polite">{trip.previously_published ? 'Plan updating — someone changed their answer.' : `Waiting for everyone to answer privately — ${trip.confirmed} of ${trip.total} done.`}</p>}
    <AutoRefresh/>
  </Shell>;
}
export default function GroupPage(props: { params: Promise<{ invite_code: string }> }) { return <Suspense fallback={<Shell><p role="status">Opening the group plan…</p></Shell>}><Group {...props}/></Suspense>; }
