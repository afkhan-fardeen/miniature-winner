import { brand } from '@/config/brand';
import type { Queryable } from '@/lib/db/queryable';

export interface EmailMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  /** Sent as the Resend `Idempotency-Key` header so a retried request cannot double-send. */
  idempotencyKey: string;
}

export type SendResult =
  | { ok: true; id: string }
  | { ok: false; retryable: boolean; status: number; error: string; retryAfterMs?: number };

/** Transport seam: ResendMailer in production, FakeMailer in tests. */
export interface Mailer {
  send(message: EmailMessage): Promise<SendResult>;
}

/** Global address suppression list (bounces, complaints). Checked before every send. */
export interface SuppressionStore {
  /** Returns the subset of `emails` (lower-cased) that must not be mailed. */
  suppressed(emails: string[]): Promise<Set<string>>;
  add(email: string, reason: 'bounce' | 'complaint' | 'suppressed', source: string): Promise<void>;
  remove(email: string): Promise<void>;
}

export interface DrainConfig {
  claimLimit: number;
  maxAttempts: number;
  backoffMs: number[];
  leaseMs: number;
  staleCancelMs: number;
  burstThreshold: number;
  siteDailyCap: number;
  orgDailyCap: number;
  orgCriticalDailyCap: number;
  maxPerSecond: number;
  /** Same-issue email cooldown by event, minutes. */
  cooldownMinutes: { opened: number; reappeared: number };
  fromAlerts: string;
  fromDigest: string;
  fromAccount: string;
  replyTo: string;
}

export const DEFAULT_DRAIN_CONFIG: DrainConfig = {
  claimLimit: 50,
  maxAttempts: 6,
  backoffMs: [30_000, 120_000, 600_000, 3_600_000, 21_600_000],
  leaseMs: 120_000,
  staleCancelMs: 30 * 60_000,
  burstThreshold: 5,
  siteDailyCap: 20,
  orgDailyCap: 100,
  orgCriticalDailyCap: 50,
  maxPerSecond: 5,
  cooldownMinutes: { opened: 1440, reappeared: 60 },
  fromAlerts: `${brand.productName} <alerts@${brand.mailDomain}>`,
  fromDigest: `${brand.productName} <digest@${brand.mailDomain}>`,
  fromAccount: `${brand.companyName} <no-reply@${brand.mailDomain}>`,
  replyTo: brand.supportEmail,
};

export interface DrainDeps {
  /** Engine-role connection. */
  db: Queryable;
  mailer: Mailer;
  suppressions: SuppressionStore;
  /** Resolves auth user ids to email addresses (Supabase admin API in production; engine role cannot read auth.users). */
  lookupEmails(userIds: string[]): Promise<Map<string, string>>;
  now?(): Date;
  sleep?(ms: number): Promise<void>;
  config?: Partial<DrainConfig>;
  onOperatorAlert?(message: string): void;
}

export interface DrainSummary {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  suppressed: number;
  cancelled: number;
  grouped: number;
  emails: number;
}
