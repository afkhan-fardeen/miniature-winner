'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Icon, Input, Select, Sheet } from '@/ui';
import styles from './issues.module.css';

interface Current {
  kind?: string | undefined;
  severity?: string | undefined;
  status?: string | undefined;
  q?: string | undefined;
}

const STATUS_OPTIONS = [
  { value: 'active', label: 'New, open and acknowledged' },
  { value: 'new', label: 'New' },
  { value: 'open', label: 'Open' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'ignored', label: 'Ignored' },
  { value: 'all', label: 'All' },
];

/**
 * Severity chips, then the filter form. From 640 px up the form is inline. On phones the path search
 * stays on screen and the rest moves into a bottom sheet behind a Filters button with a count.
 * State lives in the URL query string (UI-01), so every view is shareable and survives refresh.
 */
export function IssueFilters({
  siteId,
  current,
  kinds,
  severities,
}: {
  siteId: string;
  current: Current;
  kinds: readonly string[];
  severities: readonly string[];
}) {
  const [open, setOpen] = useState(false);
  const base = `/sites/${siteId}/issues`;
  const chipHref = (sev: string) => {
    const u = new URLSearchParams();
    if (current.kind) u.set('kind', current.kind);
    if (sev) u.set('severity', sev);
    if (current.status && current.status !== 'active') u.set('status', current.status);
    if (current.q) u.set('q', current.q);
    const s = u.toString();
    return `${base}${s ? `?${s}` : ''}`;
  };
  const activeCount =
    (current.kind ? 1 : 0) + (current.status && current.status !== 'active' ? 1 : 0);
  const filtered = Boolean(current.kind || current.severity || current.q || activeCount);
  const kindOptions = [
    { value: '', label: 'All kinds' },
    ...kinds.map((k) => ({ value: k, label: k })),
  ];
  const hidden = current.severity ? (
    <input type="hidden" name="severity" value={current.severity} />
  ) : null;

  return (
    <div className={styles.toolbar}>
      <nav aria-label="Severity" className={styles.chips}>
        {[
          ['', 'All severities'],
          ...severities.map((s) => [s, s[0]!.toUpperCase() + s.slice(1)]),
        ].map(([v, label]) => (
          <Link
            key={v}
            href={chipHref(v!)}
            className={`${styles.chip} ${(current.severity ?? '') === v ? styles.chipOn : ''}`}
            aria-current={(current.severity ?? '') === v ? 'true' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>

      <form method="get" role="search" aria-label="Filter issues" className={styles.filters}>
        {hidden}
        <Select label="Kind" name="kind" defaultValue={current.kind ?? ''} options={kindOptions} />
        <Select
          label="Status"
          name="status"
          defaultValue={current.status ?? 'active'}
          options={STATUS_OPTIONS}
        />
        <Input
          label="Path contains"
          name="q"
          type="search"
          defaultValue={current.q}
          enterKeyHint="search"
          autoCapitalize="none"
          spellCheck={false}
        />
        <Button type="submit" label="Apply filters" variant="primary" />
      </form>

      <div className={styles.mobileFilters}>
        <form
          method="get"
          role="search"
          aria-label="Search issues by path"
          className={styles.mobileSearch}
        >
          {hidden}
          {current.kind ? <input type="hidden" name="kind" value={current.kind} /> : null}
          {current.status && current.status !== 'active' ? (
            <input type="hidden" name="status" value={current.status} />
          ) : null}
          <input
            type="search"
            name="q"
            inputMode="search"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Path contains"
            placeholder="Search by path"
            defaultValue={current.q}
            className={styles.mobileSearchInput}
          />
        </form>
        <button
          type="button"
          className={styles.filterBtn}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          <Icon name="settings" size={18} />
          Filters
          {activeCount ? <span className={styles.filterCount}>{activeCount}</span> : null}
          {activeCount ? <span className="kw-sr-only"> active</span> : null}
        </button>
      </div>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Filter issues"
        footer={
          <>
            <Button label="Clear all" variant="secondary" href={base} />
            <Button label="Show results" type="submit" form="issue-filter-sheet" />
          </>
        }
      >
        <form id="issue-filter-sheet" method="get" className={styles.sheetForm}>
          {hidden}
          {current.q ? <input type="hidden" name="q" value={current.q} /> : null}
          <Select
            label="Kind"
            name="kind"
            defaultValue={current.kind ?? ''}
            options={kindOptions}
          />
          <Select
            label="Status"
            name="status"
            defaultValue={current.status ?? 'active'}
            options={STATUS_OPTIONS}
          />
        </form>
      </Sheet>
      {filtered ? (
        <Link href={base} className={styles.clear}>
          Clear filters
        </Link>
      ) : null}
    </div>
  );
}
