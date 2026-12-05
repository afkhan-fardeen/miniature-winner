/**
 * Alert payload contract shared by the engine (writer) and the outbox drainer (reader).
 * Pure module: no database or engine imports, so both sides can depend on it.
 *
 * Versioned: `v` is bumped on any breaking change; the drainer renders unknown versions as `unrenderable_payload`
 * instead of guessing. Legacy `{ template, vars }` and `{ rendered }` payloads (billing, digests, system mail)
 * remain valid and are handled by the drainer directly.
 */
import type { TemplateName, TemplateVars } from '@/emails';

export const ALERT_PAYLOAD_VERSION = 1 as const;

/** Lifecycle events the engine emits (04-engine.md). */
export type IssueAlertEvent = 'created' | 'reopened' | 'severity_raised' | 'escalated' | 'resolved';
export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface IssueAlertPayloadV1 {
  v: typeof ALERT_PAYLOAD_VERSION;
  event: IssueAlertEvent;
  issue_id: string;
  site_id: string;
  /** Condition code, for example `URL.404` or `SITE.UNREACHABLE`. */
  code: string;
  severity: AlertSeverity;
  title: string;
  /** Verified store host. */
  domain: string;
  path: string | null;
  flapping?: boolean;
}

export function buildIssueAlertPayload(
  p: Omit<IssueAlertPayloadV1, 'v'>,
): IssueAlertPayloadV1 & Record<string, unknown> {
  return { v: ALERT_PAYLOAD_VERSION, ...p };
}

const EVENTS: readonly string[] = [
  'created',
  'reopened',
  'severity_raised',
  'escalated',
  'resolved',
];

export function isIssueAlertPayload(p: unknown): p is IssueAlertPayloadV1 {
  if (typeof p !== 'object' || p === null) return false;
  const o = p as Record<string, unknown>;
  return (
    o.v === ALERT_PAYLOAD_VERSION &&
    typeof o.event === 'string' &&
    EVENTS.includes(o.event) &&
    typeof o.issue_id === 'string' &&
    typeof o.site_id === 'string' &&
    typeof o.code === 'string' &&
    typeof o.title === 'string' &&
    typeof o.domain === 'string' &&
    (o.severity === 'critical' || o.severity === 'warning' || o.severity === 'info')
  );
}

/** Drainer-level event name used for cooldowns and coalescing. */
export type DrainEvent = 'opened' | 'reappeared' | 'reminder' | 'resolved';

export function drainEventFor(payload: Record<string, unknown>): DrainEvent {
  switch (payload.event) {
    case 'reopened':
    case 'reappeared':
      return 'reappeared';
    case 'escalated':
    case 'reminder':
      return 'reminder';
    case 'resolved':
      return 'resolved';
    default:
      return 'opened';
  }
}

/** Raw `payload.event` values (engine and legacy) that belong to one drainer event, for SQL cooldown lookups. */
export function rawEventsFor(event: DrainEvent): string[] {
  switch (event) {
    case 'reappeared':
      return ['reappeared', 'reopened'];
    case 'reminder':
      return ['reminder', 'escalated'];
    case 'resolved':
      return ['resolved'];
    default:
      return ['opened', 'created', 'severity_raised'];
  }
}

/** Facts the drainer looks up at send time so the payload stays small and the email shows current data. */
export interface IssueFacts {
  first_detected?: string;
  status_code?: number | string;
  failing_urls?: number;
}

export type Selection =
  { kind: 'email'; template: TemplateName; vars: TemplateVars } | { kind: 'skip'; reason: string };

/** Subject/template selection per alert type (08-notifications-billing.md "Templates"). */
export function selectTemplate(p: IssueAlertPayloadV1, facts: IssueFacts = {}): Selection {
  // A03: resolutions are in-app only.
  if (p.event === 'resolved') return { kind: 'skip', reason: 'resolved_in_app_only' };
  const vars: TemplateVars = {
    site_host: p.domain,
    site_id: p.site_id,
    issue_id: p.issue_id,
    issue_title: p.title,
    url_path: p.path ?? '/',
    first_detected: facts.first_detected,
    status_code: facts.status_code,
  };
  if (p.code === 'SITE.UNREACHABLE') {
    return {
      kind: 'email',
      template: 'scan_failing',
      vars: {
        ...vars,
        last_error: 'Most monitored pages failed with server errors or timeouts',
        consecutive_failures: facts.failing_urls ?? 3,
      },
    };
  }
  if (p.event === 'reopened') return { kind: 'email', template: 'issue_reappeared', vars };
  if (p.severity === 'critical') return { kind: 'email', template: 'critical_issue', vars };
  // A single warning or info alert is a digest of one; the drainer merges several into one email.
  return {
    kind: 'email',
    template: 'warning_digest_burst',
    vars: {
      site_host: p.domain,
      site_id: p.site_id,
      count: 1,
      counts: {
        critical: 0,
        warning: p.severity === 'warning' ? 1 : 0,
        info: p.severity === 'info' ? 1 : 0,
      },
      issues: [{ title: p.title, severity: p.severity, url_path: p.path ?? '/' }],
    },
  };
}
