import Link from 'next/link';
import { Shell } from '@/components/shell';
export default function NotFound() { return <Shell><p className="eyebrow">Let’s find your way back</p><h1>This link isn’t available.</h1><p className="lede">It may be invalid or expired. Ask for your current trip link, or start again from home.</p><Link className="button" href="/">Back home <span aria-hidden="true">↗</span></Link></Shell>; }
