import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearFlagCache,
  FLAG_TTL_MS,
  getFlag,
  isMonitoringEnabled,
  isSitePaused,
  setFlag,
} from './index';

function fakeDb(rows: Record<string, unknown>) {
  const calls: string[] = [];
  return {
    calls,
    db: {
      async query(text: string, values?: unknown[]) {
        calls.push(text);
        if (text.startsWith('insert')) {
          rows[values![0] as string] = values![1];
          return { rows: [] };
        }
        const k = values![0] as string;
        return { rows: k in rows ? [{ value: rows[k] }] : [] };
      },
    } as never,
  };
}

describe('flags', () => {
  beforeEach(clearFlagCache);

  it('defaults when the row is missing', async () => {
    const { db } = fakeDb({});
    expect(await isMonitoringEnabled(db)).toBe(true);
    expect(await isSitePaused(db, 's1')).toBe(false);
  });

  it('kill switch off is honoured and cached for 60 s', async () => {
    const rows: Record<string, unknown> = { 'monitoring.enabled': false };
    const { db, calls } = fakeDb(rows);
    expect(await getFlag(db, 'monitoring.enabled', true, 0)).toBe(false);
    rows['monitoring.enabled'] = true;
    expect(await getFlag(db, 'monitoring.enabled', true, FLAG_TTL_MS - 1)).toBe(false);
    expect(calls).toHaveLength(1);
    expect(await getFlag(db, 'monitoring.enabled', true, FLAG_TTL_MS + 1)).toBe(true);
  });

  it('setFlag invalidates the local cache', async () => {
    const { db } = fakeDb({});
    expect(await isMonitoringEnabled(db)).toBe(true);
    await setFlag(db, 'monitoring.enabled', false);
    expect(await isMonitoringEnabled(db)).toBe(false);
  });

  it('falls back to default on malformed values', async () => {
    const { db } = fakeDb({ 'monitoring.enabled': 42 });
    expect(await isMonitoringEnabled(db)).toBe(true);
  });
});
