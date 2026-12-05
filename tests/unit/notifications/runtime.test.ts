import { describe, expect, it } from 'vitest';
import { createOutboxDrain, dbLookupEmails } from '@/lib/notifications';
import type { EngineDb } from '@/lib/engine/db';

const db = {
  query: async () => ({ rows: [{ user_id: 'u1', email: 'a@example.test' }] }),
  transaction: async () => {
    throw new Error('unused');
  },
} as unknown as EngineDb;

describe('notification runtime wiring', () => {
  it('fails closed without RESEND_API_KEY and touches no rows', async () => {
    let queried = false;
    const spy = {
      ...db,
      query: async () => ((queried = true), { rows: [] }),
    } as unknown as EngineDb;
    await expect(createOutboxDrain(spy, {}).drain({ limit: 10, now: new Date() })).rejects.toThrow(
      'resend_not_configured',
    );
    expect(queried).toBe(false);
  });
  it('maps lookup_member_emails rows to a Map and skips the query for no ids', async () => {
    const look = dbLookupEmails(db);
    expect((await look(['u1'])).get('u1')).toBe('a@example.test');
    expect((await look([])).size).toBe(0);
  });
});
