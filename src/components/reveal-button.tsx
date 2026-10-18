'use client';
import { useState, useTransition } from 'react';
import { publishPlanAction } from '@/app/actions';
export function RevealButton({ token, ready }: { token: string; ready: boolean }) {
  const [pending, startTransition] = useTransition(); const [error, setError] = useState('');
  return <div><button className="button" disabled={!ready || pending} onClick={() => {
    setError(''); startTransition(async () => { const result = await publishPlanAction(token); if (result.error) setError(result.error); });
  }}>{pending ? 'Revealing…' : 'Reveal the plan to the group'}</button>
    <p className="form-message" role="status" aria-live="polite">{error || (!ready ? 'Waiting for everyone to confirm their current answer.' : '')}</p></div>;
}
