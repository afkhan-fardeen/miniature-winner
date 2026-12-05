/**
 * Shared Sentry init options. Env-gated: without a DSN, `sentryOptions` returns null and every config file skips
 * Sentry.init, so the SDK stays a no-op (no network, no overhead).
 */
import { scrubEvent } from './scrub';

export function sentryDsn(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const d = env.NEXT_PUBLIC_SENTRY_DSN || env.SENTRY_DSN;
  return d && /^https:\/\/[^\s]+$/.test(d) ? d : undefined;
}

export function sentryOptions(env: Record<string, string | undefined> = process.env) {
  const dsn = sentryDsn(env);
  if (!dsn) return null;
  return {
    dsn,
    environment: env.VERCEL_ENV ?? env.NODE_ENV ?? 'development',
    release: env.VERCEL_GIT_COMMIT_SHA,
    // Errors are the product signal; traces are sampled lightly to stay inside the free quota.
    tracesSampleRate: 0.05,
    sendDefaultPii: false,
    // Never record request bodies or let the SDK attach full headers/cookies.
    maxBreadcrumbs: 30,
    beforeSend: <E extends object>(e: E): E => scrubEvent(e),
    beforeSendTransaction: <E extends object>(e: E): E => scrubEvent(e),
  };
}
