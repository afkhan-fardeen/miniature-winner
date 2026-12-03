/**
 * Postgres-backed suppression store. Needs `public.email_suppressions` (see docs/notifications-billing-notes.md
 * for the migration and grants the data layer must add; it does not exist yet).
 */
import type { Queryable } from '@/lib/db/queryable';
import type { SuppressionStore } from './types';

export class PgSuppressionStore implements SuppressionStore {
  constructor(private readonly db: Queryable) {}

  async suppressed(emails: string[]): Promise<Set<string>> {
    const lower = [...new Set(emails.map((e) => e.toLowerCase()))];
    if (lower.length === 0) return new Set();
    const r = await this.db.query<{ email: string }>(
      'select email from public.email_suppressions where email = any($1::text[])',
      [lower],
    );
    return new Set(r.rows.map((x) => x.email));
  }

  async add(
    email: string,
    reason: 'bounce' | 'complaint' | 'suppressed',
    source: string,
  ): Promise<void> {
    await this.db.query(
      `insert into public.email_suppressions (email, reason, source) values ($1::text, $2::text, $3::text)
       on conflict (email) do update set reason = excluded.reason, source = excluded.source`,
      [email.toLowerCase(), reason, source],
    );
  }

  async remove(email: string): Promise<void> {
    await this.db.query('delete from public.email_suppressions where email = $1::text', [
      email.toLowerCase(),
    ]);
  }
}
