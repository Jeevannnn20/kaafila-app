import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Shell } from '@/components/shell';
import { memberScreen, InvalidLink } from '@/lib/server/screens';
import { PrivateIntake } from '@/components/private-intake';
async function Member({ params }: { params: Promise<{ member_token: string }> }) {
  await connection(); const { member_token } = await params;
  let own;
  try { own = await memberScreen(member_token); } catch (error) { if (error instanceof InvalidLink) notFound(); throw error; }
  return <Shell privateScreen><PrivateIntake token={member_token} own={own}/></Shell>;
}
export default function MemberPage(props: { params: Promise<{ member_token: string }> }) { return <Suspense fallback={<Shell privateScreen><p role="status">Opening your private space…</p></Shell>}><Member {...props}/></Suspense>; }
