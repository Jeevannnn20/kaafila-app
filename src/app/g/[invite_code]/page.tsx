import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Shell } from '@/components/shell';
import { AutoRefresh } from '@/components/board-controls';
import { groupScreen, InvalidLink } from '@/lib/server/screens';
import { PlanCard } from '@/components/plan-card';
async function Group({ params }: { params: Promise<{ invite_code: string }> }) {
  await connection(); const { invite_code } = await params;
  let trip;
  try { trip = await groupScreen(invite_code); } catch (error) { if (error instanceof InvalidLink) notFound(); throw error; }
  return <Shell><p className="eyebrow">One plan, together</p><h1>{trip.name}</h1>
    {trip.status !== 'INTAKE' ? <>
      {trip.plans.length ? <section aria-label="Fitting plans" className="option-list">{trip.plans.map(plan=><PlanCard key={plan.id} plan={plan}/>)}</section> : <p className="plan-notice" role="status">{trip.no_fit ? 'Nothing fits everyone yet — try a cheaper destination, fewer nights, different dates or a different stay type.' : 'Putting the plans together…'}</p>}
    </> : <p className="lede" role="status" aria-live="polite">{trip.previously_published ? 'Plan updating — someone changed their answer.' : `Waiting for everyone to answer privately — ${trip.confirmed} of ${trip.total} done.`}</p>}
    <AutoRefresh/>
  </Shell>;
}
export default function GroupPage(props: { params: Promise<{ invite_code: string }> }) { return <Suspense fallback={<Shell><p role="status">Opening the group plan…</p></Shell>}><Group {...props}/></Suspense>; }
