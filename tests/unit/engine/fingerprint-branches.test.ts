import { describe, expect, it } from 'vitest';
import { subjectPath, resourceSubject, issueTypeFor, issueTitle } from '@/lib/engine/fingerprint';
import type { Finding } from '@/lib/engine/types';

describe('fingerprint helpers', () => {
  it('subjectPath strips query and fragment, defaults to /', () => {
    expect(subjectPath('https://a.test/p/x?y=1#z')).toBe('/p/x');
    expect(subjectPath('/img/a.png?v=2')).toBe('/img/a.png');
    expect(subjectPath('https://a.test')).toBe('/');
    expect(subjectPath('http://[bad')).toBe('http://[bad');
    expect(subjectPath('?q=1')).toBe('/');
  });
  it('resourceSubject appends the image path', () => {
    expect(resourceSubject({ path: '/p/a' })).toBe('/p/a');
    expect(resourceSubject({ path: '/p/a' }, 'https://cdn.test/i.png?v=1')).toBe('/p/a#/i.png');
  });
  it('issueTypeFor maps loops specially and others by prefix', () => {
    expect(issueTypeFor('RDR.LOOP')).toBe('redirect_loop');
    expect(typeof issueTypeFor('URL.404')).toBe('string');
  });
  it('issueTitle uses the bare title for site-wide subjects and truncates', () => {
    const f = (subject: string) => ({ code: 'URL.404', subject }) as unknown as Finding;
    expect(issueTitle(f('*'))).toBe('Page returns 404 or 410');
    expect(issueTitle(f('/p/a'))).toBe('Page returns 404 or 410: /p/a');
    expect(issueTitle(f('/' + 'a'.repeat(400)))).toHaveLength(300);
  });
});

import { alertDedupeKey, isActive, newToOpenDue, passesRequired } from '@/lib/engine/lifecycle';

describe('lifecycle branches', () => {
  it('passesRequired, isActive, newToOpenDue', () => {
    expect(passesRequired('critical')).toBeGreaterThan(1);
    expect(passesRequired('warning')).toBe(1);
    expect(isActive('new') && isActive('acknowledged') && !isActive('resolved')).toBe(true);
    const t = new Date('2026-01-01T00:00:00Z');
    expect(newToOpenDue('new', t, new Date(t.getTime() + 25 * 3_600_000))).toBe(true);
    expect(newToOpenDue('open', t, new Date(t.getTime() + 25 * 3_600_000))).toBe(false);
  });
  it('alertDedupeKey covers every event', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    expect(alertDedupeKey('i', 'created', now)).toBe('i:created:once');
    expect(alertDedupeKey('i', 'reopened', now)).toMatch(/^i:reopened:/);
    expect(alertDedupeKey('i', 'reopened', now, { flapping: true })).toMatch(/^i:reopened:/);
    expect(alertDedupeKey('i', 'severity_raised', now)).toMatch(/^i:severity_raised:/);
    expect(alertDedupeKey('i', 'escalated', now, { n: 2 })).toBe('i:escalated:2');
    expect(alertDedupeKey('i', 'escalated', now)).toBe('i:escalated:1');
  });
});
