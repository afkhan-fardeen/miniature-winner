/** Issue upsert, alert enqueue and auto-resolve on top of src/lib/db/engine.ts. Always called inside a transaction. */
import { engineDb } from '@/lib/db';
import type { Queryable } from '@/lib/db/queryable';
import type { CheckKind, IssueSeverity, Json } from '@/lib/db/types';
import { buildIssueAlertPayload } from '@/lib/notifications/payload';
import { fingerprint, issueTitle, issueTypeFor } from './fingerprint';
import {
  alertDedupeKey,
  isFlapping,
  passCounts,
  passesRequired,
  type AlertEvent,
} from './lifecycle';
import { severityFor } from './severity';
import { activeIssuesFor, getIssue, recentReopens } from './store';
import type { ConditionCode, Finding, SeverityOverrides } from './types';

export interface IssueScope {
  orgId: string;
  siteId: string;
  resourceId: string | null;
  domain: string;
  path: string | null;
  important: boolean;
  check: CheckKind;
  overrides: SeverityOverrides;
}

export type RaiseResult = {
  issueId: string;
  kind: 'created' | 'redetected' | 'reopened';
  alerted: boolean;
};

export async function emitAlert(
  tx: Queryable,
  s: IssueScope,
  issueId: string,
  event: AlertEvent | 'resolved',
  severity: IssueSeverity,
  now: Date,
  f: { code: string; title: string; evidence?: Json },
  opts: { flapping?: boolean; n?: number } = {},
): Promise<boolean> {
  const key =
    event === 'resolved'
      ? `${issueId}:resolved:${now.getTime()}`
      : alertDedupeKey(issueId, event, now, opts);
  const payload = buildIssueAlertPayload({
    event,
    issue_id: issueId,
    site_id: s.siteId,
    code: f.code,
    severity,
    title: f.title,
    domain: s.domain,
    path: s.path,
    ...(opts.flapping ? { flapping: true } : {}),
  }) as Json;
  let any = false;
  // Both channels get a row; A4's drain applies notification_prefs (email Info default off).
  for (const channel of ['email', 'in_app'] as const) {
    const created = await engineDb.enqueueAlert(tx, {
      orgId: s.orgId,
      siteId: s.siteId,
      issueId,
      channel,
      kind: event === 'resolved' ? 'info' : severity,
      dedupeKey: `${key}:${channel}`,
      payload,
    });
    any = any || created;
  }
  return any;
}

/** Confirmed finding -> issue row (create, redetect or reopen) and the alert for state changes (ISS-01, ISS-05, ISS-07, ISS-10). */
export async function raiseIssue(
  tx: Queryable,
  s: IssueScope,
  f: Finding,
  now: Date,
): Promise<RaiseResult> {
  const severity = severityFor(f, s.important, s.overrides);
  const title = issueTitle(f);
  const evidence: Json = {
    code: f.code,
    check: s.check,
    subject: f.subject,
    ...(f.flags ? { flags: f.flags as Json } : {}),
    ...(f.detail && typeof f.detail === 'object' && !Array.isArray(f.detail)
      ? { detail: f.detail }
      : {}),
  };
  const out = await engineDb.recordDetection(tx, {
    orgId: s.orgId,
    siteId: s.siteId,
    resourceId: s.resourceId,
    issueType: issueTypeFor(f.code),
    severity,
    fingerprint: fingerprint(f),
    title,
    evidence,
  });
  const info = { code: f.code, title };
  let alerted = false;
  if (out.kind === 'created') {
    alerted = await emitAlert(tx, s, out.issueId, 'created', severity, now, info);
  } else if (out.kind === 'reopened') {
    const flapping = isFlapping(await recentReopens(tx, out.issueId), now);
    alerted = await emitAlert(tx, s, out.issueId, 'reopened', severity, now, info, { flapping });
  } else if (out.severityRaised) {
    const row = await getIssue(tx, out.issueId);
    if (row && (row.status === 'new' || row.status === 'open')) {
      alerted = await emitAlert(tx, s, out.issueId, 'severity_raised', severity, now, info);
    }
  }
  return { issueId: out.issueId, kind: out.kind, alerted };
}

/**
 * A run finished without the given condition. Counts a pass for every active issue of this check whose
 * fingerprint is absent from `present` and auto-resolves after the hysteresis (ISS-06, PRS-08, URL-11).
 * `only` restricts which fingerprints may resolve (SEO changes resolve only when the condition clears).
 * New issues are opened first because the lifecycle only allows New -> Open.
 */
export async function countPasses(
  tx: Queryable,
  s: IssueScope,
  present: ReadonlySet<string>,
  now: Date,
  only?: ReadonlySet<string>,
): Promise<number> {
  const active = await activeIssuesFor(tx, s.siteId, s.resourceId, s.check);
  let resolved = 0;
  for (const i of active) {
    if (present.has(i.fingerprint)) continue;
    if (only && !only.has(i.fingerprint)) continue;
    const lastCounted = i.consecutive_passes > 0 ? i.updated_at : null;
    if (!passCounts(i.severity, lastCounted, now)) continue;
    if (i.status === 'new') await engineDb.markIssueOpen(tx, i.id);
    const r = await engineDb.recordPass(tx, s.siteId, i.fingerprint, passesRequired(i.severity));
    if (r === 'resolved') {
      resolved++;
      const code = (i.evidence.code ?? 'unknown') as ConditionCode;
      await emitAlert(tx, s, i.id, 'resolved', i.severity, now, {
        code,
        title: `Resolved: ${i.fingerprint}`,
      });
    }
  }
  return resolved;
}
