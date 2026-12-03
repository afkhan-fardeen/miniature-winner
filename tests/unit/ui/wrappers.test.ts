import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DiffView,
  EmptyState,
  ErrorState,
  KindTag,
  Meter,
  SeverityBadge,
  StatusPill,
  StepList,
  Time,
} from '@/ui';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe('UI wrapper contracts (A11Y-05)', () => {
  it('severity badge carries text, an aria-hidden icon and a screen-reader prefix', () => {
    for (const [sev, label] of [
      ['critical', 'Critical'],
      ['warning', 'Warning'],
      ['info', 'Info'],
    ] as const) {
      const out = html(h(SeverityBadge, { severity: sev }));
      expect(out).toContain(label);
      expect(out).toContain('aria-hidden="true"');
      expect(out).toContain('Severity: ');
    }
  });

  it('uses a distinct icon shape per severity', () => {
    const shapes = ['critical', 'warning', 'info'].map(
      (s) =>
        html(h(SeverityBadge, { severity: s as 'critical' })).match(/<(path|circle)[^>]*>/)?.[0],
    );
    expect(new Set(shapes).size).toBe(3);
  });

  it('status pill reads "Status: Open" and notes reopened issues', () => {
    expect(html(h(StatusPill, { status: 'open' }))).toContain('Status: ');
    expect(html(h(StatusPill, { status: 'open', reopened: true }))).toContain('(reopened)');
  });

  it('kind tag upper-cases the check code', () => {
    expect(html(h(KindTag, { kind: 'seo' }))).toContain('SEO');
  });

  it('meter exposes role, bounds and value', () => {
    const out = html(h(Meter, { label: 'Monitored URLs', value: 450, max: 500 }));
    expect(out).toContain('role="meter"');
    expect(out).toContain('aria-valuenow="450"');
    expect(out).toContain('aria-valuemax="500"');
  });

  it('step list marks the current step', () => {
    const out = html(h(StepList, { steps: ['A', 'B', 'C'], current: 1 }));
    expect(out).toContain('aria-current="step"');
    expect(out.match(/aria-current="step"/g)).toHaveLength(1);
  });

  it('error state is announced; empty state is not', () => {
    expect(html(h(ErrorState, {}))).toContain('role="alert"');
    expect(html(h(EmptyState, { title: 'No open issues' }))).not.toContain('role="alert"');
  });

  it('diff view labels before and after and shows (empty) for blanks', () => {
    const out = html(h(DiffView, { before: '', after: 'New' }));
    expect(out).toContain('Before');
    expect(out).toContain('(empty)');
    expect(out).toContain('New');
  });

  it('time renders a machine-readable value with an absolute UTC tooltip', () => {
    const now = Date.parse('2026-12-03T10:00:00Z');
    const out = html(h(Time, { iso: '2026-12-03T09:56:00Z', now }));
    expect(out).toContain('4 min ago');
    expect(out).toContain('dateTime="2026-12-03T09:56:00.000Z"');
    expect(out).toContain('title="2026-12-03 09:56 UTC"');
    expect(html(h(Time, { iso: null, now }))).toContain('Never');
  });
});
