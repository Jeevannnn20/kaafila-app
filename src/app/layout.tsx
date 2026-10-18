import type { Metadata } from 'next';
import './globals.css';
import { Analytics } from '@/components/analytics';
export const metadata: Metadata = { title: 'Kaafila', description: 'Everyone answers privately. The group sees one number.', referrer: 'no-referrer', robots: { index: false, follow: false } };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><a className="skip-link" href="#main">Skip to content</a>{children}<Analytics/></body></html>;
}
