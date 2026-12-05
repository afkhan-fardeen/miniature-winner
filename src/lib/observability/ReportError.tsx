'use client';

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

/** Call from a route error boundary: reports the error once (no-op without a DSN). */
export function useReportError(error: unknown): void {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
}
