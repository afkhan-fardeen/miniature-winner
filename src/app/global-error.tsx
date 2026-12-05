'use client';

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

/** Last-resort boundary (root layout failed). Plain markup: the design system may be what crashed. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
        <h1 style={{ fontSize: 20, fontWeight: 400 }}>Something went wrong on our side</h1>
        <p>Reload the page. If it keeps happening, contact support.</p>
      </body>
    </html>
  );
}
