import { timingSafeEqual } from 'node:crypto';

/** Constant-time check of an `Authorization: Bearer <secret>` header. Empty secrets never match. */
export function isAuthorizedCron(header: string | null, secret: string | undefined): boolean {
  if (!header || !secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
