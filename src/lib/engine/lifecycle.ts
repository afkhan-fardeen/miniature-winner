import type { IssueSeverity, IssueStatus } from '@/lib/db/types';
import { ENGINE } from './config';

/**
 * Issue lifecycle state machine. Mirrors app.issue_transition_allowed in the database exactly (ISS-03):
 * new->open | open->acknowledged,resolved,ignored | acknowledged->resolved,ignored | ignored->open | resolved->open (engine only).
 */
export const STATUSES: readonly IssueStatus[] = [
  'new',
  'open',
  'acknowledged',
  'resolved',
  'ignored',
];

export function transitionAllowed(from: IssueStatus, to: IssueStatus, byEngine: boolean): boolean {
  switch (from) {
    case 'new':
      return to === 'open';
    case 'open':
      return to === 'acknowledged' || to === 'resolved' || to === 'ignored';
    case 'acknowledged':
      return to === 'resolved' || to === 'ignored';
    case 'ignored':
      return to === 'open';
    case 'resolved':
      return byEngine && to === 'open';
  }
}

export const isActive = (s: IssueStatus) => s === 'new' || s === 'open' || s === 'acknowledged';

/** Passing checks needed to auto-resolve: Critical 2 (at least RESOLVE_PASS_GAP_MIN apart), Warning and Info 1. */
export function passesRequired(severity: IssueSeverity, cfg = ENGINE): number {
  return severity === 'critical' ? cfg.RESOLVE_PASSES : 1;
}

/** Whether a passing check at `now` counts, given when the last pass was counted (ISS-06 hysteresis). */
export function passCounts(
  severity: IssueSeverity,
  lastCountedAt: Date | null,
  now: Date,
  gapMin = ENGINE.RESOLVE_PASS_GAP_MIN,
): boolean {
  if (severity !== 'critical' || !lastCountedAt) return true;
  return now.getTime() - lastCountedAt.getTime() >= gapMin * 60_000;
}

export type RecurrenceAction = 'reopen' | 'new_row';

/** A resolved issue recurring inside REOPEN_WINDOW_D reopens the same row; later it starts a new one (ISS-07). */
export function recurrenceAction(
  resolvedAt: Date,
  now: Date,
  windowDays = ENGINE.REOPEN_WINDOW_D,
): RecurrenceAction {
  return now.getTime() - resolvedAt.getTime() <= windowDays * 86_400_000 ? 'reopen' : 'new_row';
}

/** Reopened FLAP_REOPEN_COUNT or more times in 24 h marks the issue flapping. */
export function isFlapping(
  reopenTimes: Date[],
  now: Date,
  count = ENGINE.FLAP_REOPEN_COUNT,
): boolean {
  return reopenTimes.filter((t) => now.getTime() - t.getTime() <= 86_400_000).length >= count;
}

/** Cooldown bucket (seconds floor) used in alert dedupe keys. */
export function cooldownBucket(now: Date, cooldownHours: number): number {
  return Math.floor(now.getTime() / (cooldownHours * 3_600_000));
}

export type AlertEvent = 'created' | 'reopened' | 'severity_raised' | 'escalated';

/** `issue_id:event:bucket`; a repeat inside the cooldown hits the outbox unique index and is a no-op. */
export function alertDedupeKey(
  issueId: string,
  event: AlertEvent,
  now: Date,
  opts: { flapping?: boolean; n?: number } = {},
): string {
  switch (event) {
    case 'created':
      return `${issueId}:created:once`;
    case 'reopened':
      return `${issueId}:reopened:${cooldownBucket(now, opts.flapping ? ENGINE.FLAP_ALERT_INTERVAL_H : ENGINE.REOPEN_ALERT_COOLDOWN_H)}`;
    case 'severity_raised':
      return `${issueId}:severity_raised:${cooldownBucket(now, ENGINE.ALERT_COOLDOWN_H)}`;
    case 'escalated':
      return `${issueId}:escalated:${opts.n ?? 1}`;
  }
}

/** Critical issue unresolved for 24 h emits a reminder, at most ESCALATION_MAX times (the nth is due at first + 24 h * n). */
export function escalationDue(
  severity: IssueSeverity,
  firstDetectedAt: Date,
  sent: number,
  now: Date,
  cfg: { ESCALATION_MAX: number; ALERT_COOLDOWN_H: number } = ENGINE,
): boolean {
  if (severity !== 'critical' || sent >= cfg.ESCALATION_MAX) return false;
  return now.getTime() >= firstDetectedAt.getTime() + (sent + 1) * cfg.ALERT_COOLDOWN_H * 3_600_000;
}

/** New becomes Open 24 h after creation if nothing else opened it. */
export const newToOpenDue = (status: IssueStatus, createdAt: Date, now: Date): boolean =>
  status === 'new' && now.getTime() - createdAt.getTime() >= ENGINE.NEW_TO_OPEN_H * 3_600_000;

/** More than BURST_THRESHOLD open issues with one condition code on a site inside the window collapse into a parent issue. */
export function shouldCollapse(detectedAt: Date[], now: Date): boolean {
  const from = now.getTime() - ENGINE.BURST_WINDOW_MIN * 60_000;
  return detectedAt.filter((t) => t.getTime() >= from).length > ENGINE.BURST_THRESHOLD;
}
