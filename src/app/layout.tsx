import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import { brand } from '@/config/brand';
import { Providers } from './providers';

// Hoplite type: Geist for interface text and Geist Mono for code, both self-hosted at build time
// (no runtime request to Google), variable weight, size-adjusted fallback so there is no layout shift.
// Display and long copy use the system sans stack (see --kw-font-display in globals.css).
const sans = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const viewport: Viewport = {
  themeColor: '#eaeaea',
};

export const metadata: Metadata = {
  title: { default: brand.productName, template: `%s | ${brand.productName}` },
  description: brand.description,
  applicationName: brand.productName,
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
    siteName: brand.productName,
    title: `${brand.productName}: know when something breaks in your Shopify store`,
    description: 'Storefront monitoring. Public pages only, no store access.',
    images: [{ url: '/og/default.png', width: 1200, height: 630, alt: brand.productName }],
  },
  twitter: {
    card: 'summary_large_image',
    title: brand.productName,
    description: brand.tagline,
    images: ['/og/default.png'],
  },
  metadataBase: new URL(brand.marketingUrl),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
