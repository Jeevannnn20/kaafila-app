'use client';
export type AnalyticsEvent = 'trip_created' | 'invite_copied' | 'member_opened' | 'deferral_shown' | 'member_confirmed';
const allowed = new Set<string>(['trip_created', 'invite_copied', 'member_opened', 'deferral_shown', 'member_confirmed']);
// PostHog normally attaches URLs and browser metadata. Strip them, including
// bearer-token paths/referrers. Never accept arbitrary form or event properties.
export function analyticsProperties(properties: Record<string, unknown>) {
  const safe: Record<string, unknown> = {};
  for (const key of ['distinct_id', '$lib', '$lib_version', '$insert_id']) {
    if (typeof properties[key] === 'string') safe[key] = properties[key];
  }
  return safe;
}
let client: typeof import('posthog-js').default | undefined;
let starting: Promise<void> | undefined;
const queue: AnalyticsEvent[] = [];
export function initAnalytics() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key || starting) return starting;
  starting = import('posthog-js').then(({ default: posthog }) => {
    posthog.init(key, {
      autocapture: false, capture_pageview: false, capture_pageleave: false,
      disable_session_recording: true, disable_surveys: true,
      advanced_disable_feature_flags: true, persistence: 'memory', person_profiles: 'identified_only',
      before_send: event => event && allowed.has(event.event)
        ? { ...event, properties: analyticsProperties(event.properties || {}) } : null,
    });
    client = posthog;
    for (const event of queue.splice(0)) client.capture(event);
  }).catch(() => { queue.length = 0; });
  return starting;
}
export function track(event: AnalyticsEvent) {
  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY || !allowed.has(event)) return;
  if (client) client.capture(event); else { queue.push(event); void initAnalytics(); }
}
