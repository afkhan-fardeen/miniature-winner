'use client';

import { useReportError } from '@/lib/observability/ReportError';
import { Button, ErrorState } from '@/ui';

export default function AppError({ error, reset }: { error: Error; reset: () => void }) {
  useReportError(error);
  return (
    <ErrorState action={<Button label="Try again" onClick={reset} />}>
      Check your connection and try again. If it keeps happening, contact support.
    </ErrorState>
  );
}
