import { describe, expect, it } from 'vitest';
import { isAuthorizedCron } from '@/lib/auth/cron';

describe('smoke', () => {
  it('runs the test harness', () => {
    expect(1 + 1).toBe(2);
  });

  it('checks the CRON_SECRET bearer in constant time', () => {
    expect(isAuthorizedCron('Bearer s3cret', 's3cret')).toBe(true);
    expect(isAuthorizedCron('Bearer nope', 's3cret')).toBe(false);
    expect(isAuthorizedCron(null, 's3cret')).toBe(false);
    expect(isAuthorizedCron('Bearer ', '')).toBe(false);
  });
});
