/**
 * Change detector, issue lifecycle and job processing. Pure functions are exported individually for tests;
 * runWorker and runTick are the stateful entry points used by src/app/api/internal.
 */
export { ENGINE, engineConfig, type EngineConfig } from './config';
export * from './types';
export { fingerprint, issueTitle, issueTypeFor, resourceSubject, subjectPath } from './fingerprint';
export { severityFor, SEVERITY_RANK } from './severity';
export {
  confirmationPlan,
  afterFailedAttempt,
  type ConfirmationPlan,
  type ConfirmDecision,
} from './confirm';
export * from './seo';
export * from './detect';
export * from './sitemap';
export * from './lifecycle';
export { healthScore, scoreIsStale, type HealthScore, type ScoreIssue } from './health';
export { PLAN_CAPS, selectMonitored, canAddSite, canAddWatchlist, urlsRemaining } from './limits';
export * from './schedule';
export { backoffDelaySeconds } from './backoff';
export { fromPool, type EngineDb } from './db';
export { defaultDeps, type EngineDeps } from './deps';
export { processJob, type JobOutcome } from './process';
export { runWorker, type WorkerSummary, type WorkerOptions } from './worker';
export { runTick, type OutboxDrain, type TickOptions, type TickSummary } from './tick';
export { postWorkers } from './dispatch';
export { createRuntimeDeps, loadOutboxDrain, newWorkerId } from './runtime';
export {
  createEngineScanService,
  SCAN_NOW_COOLDOWN_S,
  type EngineScanService,
  type ScanProgressView,
} from './scan-service';
export * from './maintenance';
export { createCanary, controlUrlsFromEnv, globalOutageTripped, GLOBAL_BREAKER } from './canary';
