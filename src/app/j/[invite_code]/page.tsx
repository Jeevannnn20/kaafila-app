import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Shell } from '@/components/shell';
import { joinScreen, InvalidLink } from '@/lib/server/screens';
import { chooseMemberAction } from '@/app/actions';
async function Join({ params, searchParams }: { params: Promise<{ invite_code: string }>; searchParams: Promise<{ claimed?: string }> }) {
  await connection(); const { invite_code } = await params;
  let trip;
  try { trip = await joinScreen(invite_code); } catch (error) { if (error instanceof InvalidLink) notFound(); throw error; }
  const claimed = (await searchParams).claimed === '1';
  return <Shell><p className="eyebrow">{trip.name}</p><h1>Which one is you?</h1><p className="lede">Your answer has its own little space.</p><>{claimed && <p className="link-notice" role="alert">That private space has already been opened. Use your original private link or the browser you first used.</p>}</><ul className="name-list">{trip.members.map(member => <li key={member.id}><form action={chooseMemberAction.bind(null, invite_code, member.id)}><button className="name-button" disabled={member.status === 'DROPPED'}>{member.display_name}<span aria-hidden="true">↗</span></button></form></li>)}</ul><p className="helper">Only pick your own name.</p></Shell>;
}
export default function JoinPage(props: { params: Promise<{ invite_code: string }>; searchParams: Promise<{ claimed?: string }> }) { return <Suspense fallback={<Shell><p role="status">Finding your people…</p></Shell>}><Join {...props}/></Suspense>; }
