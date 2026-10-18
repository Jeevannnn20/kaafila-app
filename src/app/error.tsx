'use client';
import Link from 'next/link';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <div className="shell shared"><main className="content"><p className="wordmark">Kaafila.</p><h1>A small pause.</h1><p role="alert">We couldn’t load this page. Please try again.</p><button className="button" onClick={reset}>Try again</button><Link className="text-link" href="/">Back home</Link></main></div>;
}
