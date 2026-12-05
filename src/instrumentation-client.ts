import * as Sentry from '@sentry/nextjs';
import { sentryOptions } from '@/lib/observability/options';

// NEXT_PUBLIC_SENTRY_DSN is inlined at build time; without it nothing is initialised.
const options = sentryOptions({
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  NODE_ENV: process.env.NODE_ENV,
});
if (options) {
  Sentry.init({ ...options, integrations: [] });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
