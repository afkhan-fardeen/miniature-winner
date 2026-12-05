'use client';

import { brand } from '@/config/brand';
import { useReportError } from '@/lib/observability/ReportError';
import { Button, ErrorState } from '@/ui';

/** Root error boundary for routes outside the app shell (marketing, auth). */
export default function RootError({ error, reset }: { error: Error; reset: () => void }) {
  useReportError(error);
  return (
    <main
      id="main"
      style={{ minBlockSize: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}
    >
      <div style={{ inlineSize: 'min(100%, 560px)' }}>
        <ErrorState
          title="Something went wrong on our side"
          action={<Button label="Try again" onClick={reset} />}
        >
          Reload the page. If it keeps happening, email {brand.supportEmail}.
        </ErrorState>
      </div>
    </main>
  );
}
