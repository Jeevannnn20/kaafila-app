import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Shell } from '@/components/shell';
import { AutoRefresh, CopyButton } from '@/components/board-controls';
import { InvalidLink, organiserScreen } from '@/lib/server/screens';
import { LockNowButton } from '@/components/review-controls';
import { RevealButton } from '@/components/reveal-button';
import { statusLabels } from '@/lib/shared/intake';
async function Board({ params }: { params: Promise<{ organiser_token: string }> }) {
  await connection(); const { organiser_token } = await params;
  let trip;
  try { trip = await organiserScreen(organiser_token); } catch (error) { if (error instanceof InvalidLink) notFound(); throw error; }
  const share = `Planning ${trip.name}. Answer privately — takes 30 seconds: ${trip.inviteURL}`;
  return <Shell><p className="eyebrow">Your people, one plan</p><h1>{trip.name}</h1><p className="lede">You share the link.<br/>We keep the answers private.</p>
    <section className="invite-section" aria-labelledby="invite-title"><h2 id="invite-title">Bring everyone in.</h2><label htmlFor="invite-link">Invite link</label><input className="invite-input" id="invite-link" readOnly value={trip.inviteURL}/><div className="button-row"><CopyButton text={trip.inviteURL} invite>Copy link</CopyButton><a className="button outline compact" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">Share on WhatsApp <span aria-hidden="true">↗</span></a></div></section>
    <section className="members-section" aria-labelledby="people-title"><div className="section-heading"><h2 id="people-title">Your people</h2><span className="counter" aria-live="polite" aria-atomic="true">{trip.counts.confirmed} of {trip.counts.active} confirmed</span></div>
      <ul className="member-list">{trip.members.map((member, index) => <li key={index}><div><span className="member-name">{member.display_name}</span><span role="status" aria-live="polite" aria-atomic="true" className={`status-chip status-${member.status.toLowerCase()}`}>{statusLabels[member.status]}</span></div><CopyButton text={`Hey ${member.display_name}, just need your private answer for ${trip.name} — only Kaafila sees it: ${trip.inviteURL}`}>Copy nudge</CopyButton></li>)}</ul><AutoRefresh/>
    </section>
    {trip.status==='LOCKED'&&<section className="ready-section"><h2>Plan locked</h2><p>Collect shares (coming next)</p><a className="button outline" href={new URL(trip.groupURL).pathname}>View group plan</a></section>}
    {trip.status!=='INTAKE'&&trip.status!=='LOCKED'&&<section className="ready-section"><h2>Group review</h2><p>{trip.review.ranked_count} of {trip.counts.active} have ranked the plans</p><LockNowButton token={organiser_token} enabled={trip.review.can_lock_now}/><a className="button outline" href={new URL(trip.groupURL).pathname}>Review group plans</a></section>}
    {trip.status==='LOCKED'?null:trip.status === 'PUBLISHED' ? <section className="ready-section" aria-labelledby="group-title"><p className="eyebrow">The plan is ready</p><h2 id="group-title">One link for the group.</h2><label htmlFor="group-link">Group plan link</label><input className="invite-input" id="group-link" readOnly value={trip.groupURL}/><div className="button-row"><CopyButton text={trip.groupURL}>Copy group link</CopyButton><a className="button outline compact" href={`https://wa.me/?text=${encodeURIComponent(`The plan for ${trip.name} is ready — ${trip.groupURL}`)}`} target="_blank" rel="noreferrer">Share plan on WhatsApp <span aria-hidden="true">↗</span></a><a className="button outline compact" href={new URL(trip.groupURL).pathname}>View group plan</a></div></section> :
      <section className="ready-section" aria-live="polite"><p className="eyebrow">{trip.status === 'READY' ? 'Everyone’s in' : 'One answer at a time'}</p><h2>{trip.status === 'READY' ? 'Ready for the good part.' : 'The plan starts with everyone.'}</h2><RevealButton token={organiser_token} ready={trip.status === 'READY'}/></section>}
    <p className="board-privacy">Names and progress, never anyone’s budget or preferences.</p>
  </Shell>;
}
export default function OrganiserPage(props: { params: Promise<{ organiser_token: string }> }) { return <Suspense fallback={<Shell><p role="status">Getting your trip ready…</p></Shell>}><Board {...props}/></Suspense>; }
