/** Error reporting helpers. All calls are safe no-ops when Sentry is not initialised (no DSN). */
import * as Sentry from '@sentry/nextjs';
import { scrubString } from './scrub';

export { scrubEvent, scrubString, scrubUrl, scrubValue } from './scrub';
export { sentryDsn, sentryOptions } from './options';

export interface ErrorContext {
  siteId?: string | null;
  jobId?: string | number | null;
  jobKind?: string | null;
  area?: string;
}

/** Reports an error with `site_id` and `job_id` tags (ids only, never URLs, bodies or emails). */
export function captureError(error: unknown, ctx: ErrorContext = {}): void {
  if (!Sentry.getClient()) return;
  Sentry.withScope((scope) => {
    if (ctx.siteId) scope.setTag('site_id', ctx.siteId);
    if (ctx.jobId !== undefined && ctx.jobId !== null) scope.setTag('job_id', String(ctx.jobId));
    if (ctx.jobKind) scope.setTag('job_kind', ctx.jobKind);
    if (ctx.area) scope.setTag('area', ctx.area);
    const err = error instanceof Error ? error : new Error(scrubString(String(error)));
    Sentry.captureException(err);
  });
}

/** For EngineDeps.onError / onDead. */
export function captureJobError(
  job: { id: number | string; site_id?: string | null; kind?: string },
  error: unknown,
): void {
  captureError(error, {
    siteId: job.site_id ?? null,
    jobId: job.id,
    jobKind: job.kind ?? null,
    area: 'engine',
  });
}

/** Server-side log of a domain-verification attempt (method, outcome, reason only; no host or token). */
export function logVerification(e: { method: string; outcome: string; reason?: string }): void {
  console.warn(`[verification] method=${e.method} outcome=${e.outcome} reason=${e.reason ?? '-'}`);
  if (e.outcome === 'verified' || !Sentry.getClient()) return;
  Sentry.withScope((scope) => {
    scope.setTag('area', 'verification');
    scope.setTag('verify_method', e.method);
    scope.setTag('verify_reason', e.reason ?? 'none');
    scope.setLevel('info');
    Sentry.captureMessage(`verification ${e.outcome}`);
  });
}
