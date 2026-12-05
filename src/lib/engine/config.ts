/** Every tunable engine value in one module (04-engine.md "Engine constants"). Tests reference these names. */
export const ENGINE = {
  CONFIRM_DELAY_S: 60,
  CONFIRM_JITTER_S: 15,
  CONFIRM_THIRD_ATTEMPT_S: 240,
  CONFIRM_DELAY_LOW_MIN: 10,
  SEO_GRACE_MIN: 10,
  SITEMAP_RECHECK_MIN: 15,
  SITEMAP_VANISH_RATIO: 0.1,
  SITEMAP_VANISH_MIN: 20,
  RESOLVE_PASSES: 2,
  RESOLVE_PASS_GAP_MIN: 10,
  REOPEN_WINDOW_D: 30,
  ALERT_COOLDOWN_H: 24,
  ESCALATION_MAX: 3,
  REOPEN_ALERT_COOLDOWN_H: 1,
  FLAP_REOPEN_COUNT: 3,
  FLAP_ALERT_INTERVAL_H: 6,
  NEW_TO_OPEN_H: 24,
  BURST_THRESHOLD: 5,
  BURST_WINDOW_MIN: 10,
  /** Site-down breaker (URL-08): minimum failing URL checks, and share of the site's URL checks, that collapse into SITE.UNREACHABLE. */
  SITE_DOWN_MIN_FAILING: 3,
  SITE_DOWN_RATIO: 0.5,
  VOLATILE_CHANGES: 3,
  VOLATILE_WINDOW: 5,
  MAX_REDIRECT_HOPS: 5,
  RDR_CHAIN_WARN_HOPS: 3,
  PER_SITE_CONCURRENCY: 2,
  REQUEST_SPACING_MS: 250,
  TIMEOUT_PAGE_S: 15,
  TIMEOUT_IMAGE_S: 8,
  TIMEOUT_SITEMAP_S: 20,
  PAGE_BODY_CAP_BYTES: 1_000_000,
  SITEMAP_MAX_BYTES: 52_428_800,
  SITEMAP_MAX_URLS: 50_000,
  IMAGES_PER_PRODUCT: 5,
  IMG_WATCHLIST_INTERVAL_H: 6,
  IMG_DEFAULT_INTERVAL_H: 24,
  T0_INTERVAL_MIN: 15,
  SITEMAP_INTERVAL_MIN: 15,
  SITEMAP_INTERVAL_STARTER_MIN: 60,
  RDR_INTERVAL_H: 6,
  SWEEP_INTERVAL_H: 24,
  SEO_INTERVAL_H: 24,
  RETIRED_URL_DAYS: 90,
  DISPATCH_MAX_JOBS_PER_SITE: 20,
  SCORE_BASE_CRITICAL: 15,
  SCORE_BASE_WARNING: 4,
  SCORE_IMPORTANT_MULT: 2,
  SCORE_EXTRA_ISSUE_WEIGHT: 0.25,
  SCORE_ACK_WEIGHT: 0.5,
  SCORE_CAP_CRITICAL_CODE: 30,
  SCORE_CAP_WARNING_CODE: 12,
  SCORE_STALE_FACTOR: 2,
  // worker and tick (02-architecture.md)
  // Vercel Hobby caps a function at 60 s. Stop claiming at 25 s; a job is capped at 30 s, so 55 s worst case.
  WORKER_MAX_DURATION_S: 60,
  WORKER_STOP_CLAIMING_S: 25,
  WORKER_CLAIM_BATCH: 25,
  WORKER_PARALLEL: 5,
  JOBS_PER_WORKER: 150,
  MAX_WORKERS: 10,
  WATCHLIST_CAPS: { starter: 25, growth: 100, scale: 250 },
} as const;

export type EngineConfig = { -readonly [K in keyof typeof ENGINE]: number } & {
  WATCHLIST_CAPS: Record<'starter' | 'growth' | 'scale', number>;
};

/** Per-environment overrides (tests shrink the delays). */
export function engineConfig(overrides: Partial<EngineConfig> = {}): EngineConfig {
  return { ...ENGINE, ...overrides } as EngineConfig;
}
