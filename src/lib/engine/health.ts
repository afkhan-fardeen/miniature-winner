import type { IssueSeverity, IssueStatus } from '@/lib/db/types';
import { ENGINE } from './config';

export interface ScoreIssue {
  code: string;
  severity: IssueSeverity;
  status: IssueStatus;
  important: boolean;
  label?: string;
}

export interface ScoreContribution {
  code: string;
  severity: IssueSeverity;
  issues: number;
  points: number;
  capped: boolean;
}

export interface HealthScore {
  score: number;
  penalty: number;
  contributions: ScoreContribution[];
}

const BASE = (s: IssueSeverity) =>
  s === 'critical' ? ENGINE.SCORE_BASE_CRITICAL : s === 'warning' ? ENGINE.SCORE_BASE_WARNING : 0;
const STATUS_W = (s: IssueStatus) =>
  s === 'acknowledged' ? ENGINE.SCORE_ACK_WEIGHT : s === 'new' || s === 'open' ? 1 : 0;

/**
 * Health score = 100 - penalty, floored at 0 (04-engine.md). Per condition code: sort issue points descending,
 * first at 100%, each further at 25%, cap 30 (Critical codes) or 12 (Warning codes). Acknowledged 50%; Ignored and Resolved 0.
 * Every contribution is returned so the UI can explain the number.
 */
export function healthScore(issues: ScoreIssue[]): HealthScore {
  const byCode = new Map<string, { sev: IssueSeverity; pts: number[] }>();
  for (const i of issues) {
    const w = STATUS_W(i.status);
    const base = BASE(i.severity);
    if (w === 0 || base === 0) continue;
    const pts = base * (i.important ? ENGINE.SCORE_IMPORTANT_MULT : 1) * w;
    const e = byCode.get(i.code) ?? { sev: i.severity, pts: [] };
    if (i.severity === 'critical') e.sev = 'critical';
    e.pts.push(pts);
    byCode.set(i.code, e);
  }
  const contributions: ScoreContribution[] = [];
  let penalty = 0;
  for (const [code, e] of byCode) {
    const sorted = [...e.pts].sort((a, b) => b - a);
    const raw = sorted.reduce(
      (s, p, idx) => s + (idx === 0 ? p : p * ENGINE.SCORE_EXTRA_ISSUE_WEIGHT),
      0,
    );
    const cap =
      e.sev === 'critical' ? ENGINE.SCORE_CAP_CRITICAL_CODE : ENGINE.SCORE_CAP_WARNING_CODE;
    const points = Math.min(raw, cap);
    contributions.push({ code, severity: e.sev, issues: sorted.length, points, capped: raw > cap });
    penalty += points;
  }
  contributions.sort((a, b) => b.points - a.points || a.code.localeCompare(b.code));
  return { score: Math.max(0, Math.round(100 - penalty)), penalty, contributions };
}

/** "Score may be out of date" when the last fully successful scan is older than 2x its interval. */
export function scoreIsStale(lastSuccessAt: Date | null, intervalMs: number, now: Date): boolean {
  if (!lastSuccessAt) return true;
  return now.getTime() - lastSuccessAt.getTime() > ENGINE.SCORE_STALE_FACTOR * intervalMs;
}
