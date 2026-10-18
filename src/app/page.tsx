import Link from 'next/link';
import Image from 'next/image';
import { Shell } from '@/components/shell';
export default function Home() {
  return <Shell wide><div className="landing"><div className="landing-copy"><p className="eyebrow">Good friends. Less guesswork.</p><h1>Plan the trip.<br/><em>Skip the awkward part.</em></h1><p className="lede">Everyone answers privately.<br/>The group sees one number.</p><Link className="button" href="/new">Start a trip <span aria-hidden="true">↗</span></Link><p className="small-note">No group budget chat required.</p></div><div className="trip-art"><Image src="/design/opening-trip.webp" alt="A folded map, ready for a trip" width={540} height={400} priority/><span className="art-caption">A little less organising.<br/>A little more going.</span></div></div></Shell>;
}
