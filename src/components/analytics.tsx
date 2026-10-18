'use client';
import { useEffect, useRef } from 'react';
import { initAnalytics, track, type AnalyticsEvent } from '@/lib/client/analytics';
export function Analytics() { useEffect(() => { void initAnalytics(); }, []); return null; }
export function Track({ event }: { event: AnalyticsEvent }) {
  const sent = useRef(false);
  useEffect(() => { if (!sent.current) { sent.current = true; track(event); } }, [event]);
  return null;
}
