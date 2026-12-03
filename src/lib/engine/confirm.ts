import type { IssueSeverity } from '@/lib/db/types';
import { ENGINE, type EngineConfig } from './config';

export interface ConfirmationPlan {
  /** Failed attempts needed (including the first) before an issue may be created. */
  attemptsRequired: number;
  /** Seconds to wait before attempt n+2 (index 0 = delay after the first attempt). */
  delaysS: number[];
}

/**
 * Confirmation policy (04-engine.md). Critical: deterministic 2 attempts (+60 s, +/-15 s jitter),
 * transient 3 attempts (+60 s, then third at +240 s after the first). Warning and Info: 2 attempts 10 min apart.
 * `rand` in [0,1) supplies the jitter so tests are deterministic.
 */
export function confirmationPlan(
  severity: IssueSeverity,
  transient: boolean,
  cfg: Pick<
    EngineConfig,
    'CONFIRM_DELAY_S' | 'CONFIRM_JITTER_S' | 'CONFIRM_THIRD_ATTEMPT_S' | 'CONFIRM_DELAY_LOW_MIN'
  > = ENGINE,
  rand: () => number = Math.random,
): ConfirmationPlan {
  if (severity !== 'critical') {
    return { attemptsRequired: 2, delaysS: [cfg.CONFIRM_DELAY_LOW_MIN * 60] };
  }
  const jitter = Math.round((rand() * 2 - 1) * cfg.CONFIRM_JITTER_S);
  const first = Math.max(1, cfg.CONFIRM_DELAY_S + jitter);
  if (!transient) return { attemptsRequired: 2, delaysS: [first] };
  return {
    attemptsRequired: 3,
    delaysS: [first, Math.max(1, cfg.CONFIRM_THIRD_ATTEMPT_S - first)],
  };
}

export type ConfirmDecision =
  | { action: 'confirm' }
  | { action: 'recheck'; delayS: number; nextAttempt: number }
  | { action: 'dismiss'; reason: 'recovered' | 'disagreed' };

/**
 * Decide after a failed attempt. `attempt` is 1 for the first failure. `agrees` is false when the
 * current findings do not match the previous attempt's (guards against flapping and stale CDN variants).
 */
export function afterFailedAttempt(
  plan: ConfirmationPlan,
  attempt: number,
  agrees: boolean,
): ConfirmDecision {
  if (attempt > 1 && !agrees) return { action: 'dismiss', reason: 'disagreed' };
  if (attempt >= plan.attemptsRequired) return { action: 'confirm' };
  return {
    action: 'recheck',
    delayS: plan.delaysS[attempt - 1] ?? plan.delaysS[plan.delaysS.length - 1]!,
    nextAttempt: attempt + 1,
  };
}
