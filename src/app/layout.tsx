import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'Klyroo Watch', template: '%s | Klyroo Watch' },
  description:
    'Know when something breaks in your Shopify store. Public pages only, no store access.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_MARKETING_URL || 'https://watch.useklyroo.com'),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
