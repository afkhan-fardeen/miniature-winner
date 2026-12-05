/**
 * Production wiring for the tick: builds the outbox drain from env. Fails closed: without RESEND_API_KEY
 * the drain throws (the tick records `{ error }`), nothing is claimed and queued alerts stay pending.
 */
import type { EngineDb } from '@/lib/engine/db';
import type { OutboxDrain } from '@/lib/engine/tick';
import { drainOutbox } from './drain';
import { enqueueDueDigests } from './digest';
import { ResendMailer } from './resend';
import { PgSuppressionStore } from './suppressions';
import type { DrainDeps } from './types';

/** Emails for auth user ids via the definer function from migration 9 (the engine role cannot read auth.users). */
export function dbLookupEmails(db: EngineDb): DrainDeps['lookupEmails'] {
  return async (ids) => {
    const out = new Map<string, string>();
    if (ids.length === 0) return out;
    const r = await db.query<{ user_id: string; email: string }>(
      'select user_id::text as user_id, email from public.lookup_member_emails($1::uuid[])',
      [ids],
    );
    for (const row of r.rows) out.set(row.user_id, row.email);
    return out;
  };
}

export function createOutboxDrain(
  db: EngineDb,
  env: Record<string, string | undefined> = process.env,
): OutboxDrain {
  return {
    async drain({ limit }) {
      const apiKey = env.RESEND_API_KEY;
      if (!apiKey) throw new Error('resend_not_configured');
      // Digests first so due ones are drained in the same tick. A failure here must not block alerts.
      await enqueueDueDigests(db).catch(() => undefined);
      const s = await drainOutbox({
        db,
        mailer: new ResendMailer({ apiKey }),
        suppressions: new PgSuppressionStore(db),
        lookupEmails: dbLookupEmails(db),
        config: { claimLimit: Math.min(limit, 200) },
      });
      return { sent: s.sent, failed: s.failed, suppressed: s.suppressed + s.cancelled };
    },
  };
}
