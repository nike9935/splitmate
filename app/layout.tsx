import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';

export const metadata: Metadata = {
  title: 'SplitMate — split expenses without the awkward maths',
  description:
    'SplitMate keeps track of who paid what on trips, shared flats and events. Add friends by name, split any way you like, and settle up in the fewest possible payments.',
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1319' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = cookies().get('sm_theme')?.value === 'dark' ? 'dark' : '';
  return (
    <html lang="en-IN" className={theme} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
