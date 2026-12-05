import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Bricolage_Grotesque, Instrument_Sans } from 'next/font/google';
import { Providers } from './providers';

// Self-hosted at build time (no runtime request to Google); two variable files, size-adjusted fallbacks.
const display = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  axes: ['opsz'],
});
const text = Instrument_Sans({ subsets: ['latin'], variable: '--font-text', display: 'swap' });

export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f1f1ed' },
    { media: '(prefers-color-scheme: dark)', color: '#0e0f12' },
  ],
};

export const metadata: Metadata = {
  title: { default: 'Klyroo Watch', template: '%s | Klyroo Watch' },
  description:
    'Know when something breaks in your Shopify store. Public pages only, no store access.',
  applicationName: 'Klyroo Watch',
  manifest: '/site.webmanifest',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: '32x32' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  openGraph: {
    type: 'website',
    siteName: 'Klyroo Watch',
    title: 'Klyroo Watch: know when something breaks in your Shopify store',
    description: 'Storefront monitoring. Public pages only, no store access.',
    images: [{ url: '/og/default.png', width: 1200, height: 630, alt: 'Klyroo Watch' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Klyroo Watch',
    description: 'Know when something breaks in your Shopify store.',
    images: ['/og/default.png'],
  },
  metadataBase: new URL(process.env.NEXT_PUBLIC_MARKETING_URL || 'https://watch.useklyroo.com'),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
