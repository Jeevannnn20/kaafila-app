'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { track } from '@/lib/client/analytics';
export function AutoRefresh() {
  const router = useRouter(); const [, startTransition] = useTransition();
  useEffect(() => { const timer = setInterval(() => { startTransition(() => router.refresh()); }, 10000); return () => clearInterval(timer); }, [router]);
  return <p className="helper refresh-note"><span className="live-dot" aria-hidden="true"/> Updates every 10 seconds</p>;
}
export function CopyButton({ text, children, invite = false }: { text: string; children: React.ReactNode; invite?: boolean }) {
  const [message, setMessage] = useState('');
  return <span className="copy-control"><button className="button outline compact" type="button" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setMessage('Copied'); if (invite) track('invite_copied'); }
    catch { setMessage('Copy unavailable. Select and copy the invite link above.'); }
  }}>{children}</button><span className="copy-message" role="status" aria-live="polite">{message}</span></span>;
}
