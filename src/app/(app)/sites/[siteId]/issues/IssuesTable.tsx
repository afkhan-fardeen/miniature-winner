'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import {
  Banner,
  Button,
  Checkbox,
  FormDialog,
  IconButton,
  KindTag,
  Select,
  SeverityBadge,
  StatusPill,
  Time,
  useNotify,
  type IssueStatus,
} from '@/ui';
import type { IssueAction, IssueView } from '@/app/_data';
import { issueActionsAction } from '../../../actions';
import styles from './issues.module.css';

export function IssuesTable({
  siteId,
  rows,
  total,
  canTriage,
}: {
  siteId: string;
  rows: IssueView[];
  total: number;
  canTriage: boolean;
}) {
  const router = useRouter();
  const notify = useNotify();
  const heading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [override, setOverride] = useState<Record<string, IssueStatus>>({});
  const [ignoreFor, setIgnoreFor] = useState<string[] | null>(null);
  const [duration, setDuration] = useState<'24h' | '7d' | '30d' | 'forever'>('7d');
  const [scope, setScope] = useState<'resource' | 'kind'>('resource');
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const run = async (ids: string[], action: IssueAction, via: 'row' | 'bulk') => {
    const optimistic: IssueStatus =
      action.type === 'acknowledge'
        ? 'acknowledged'
        : action.type === 'ignore'
          ? 'ignored'
          : action.type === 'reopen'
            ? 'open'
            : 'resolved';
    const prev = Object.fromEntries(
      ids.map((id) => [id, rows.find((r) => r.id === id)?.status ?? 'open']),
    );
    setOverride((o) => ({ ...o, ...Object.fromEntries(ids.map((id) => [id, optimistic])) }));
    setError(null);
    try {
      const r = await issueActionsAction(siteId, ids, action, via);
      if (r.updated === 0) throw new Error('none');
      const msg =
        r.failed > 0 ? `${r.updated} updated, ${r.failed} failed` : `${r.updated} updated`;
      notify(
        msg,
        action.type === 'acknowledge' && r.failed === 0
          ? {
              durationMs: 8000,
              action: {
                label: 'Undo',
                onClick: () => {
                  void issueActionsAction(siteId, ids, { type: 'reopen' }, via).then(() =>
                    router.refresh(),
                  );
                },
              },
            }
          : {},
      );
      setSelected(new Set());
      router.refresh();
      // Focus moves to the table heading after a row action (A11Y-04).
      setTimeout(() => heading.current?.focus(), 50);
    } catch {
      setOverride((o) => ({ ...o, ...(prev as Record<string, IssueStatus>) }));
      setError("We couldn't update those issues. Check your connection and try again.");
    }
  };

  const ids = [...selected];
  return (
    <div>
      <h2 className={styles.heading} tabIndex={-1} ref={heading}>
        {total} {total === 1 ? 'issue' : 'issues'}
      </h2>
      {error ? <Banner status="error" title={error} /> : null}
      {canTriage && selected.size > 0 ? (
        <div className={styles.bulk} role="region" aria-label="Bulk actions">
          <span>{selected.size} selected</span>
          <Button label="Acknowledge" onClick={() => run(ids, { type: 'acknowledge' }, 'bulk')} />
          <Button label="Resolve" onClick={() => run(ids, { type: 'resolve' }, 'bulk')} />
          <Button label="Ignore" onClick={() => setIgnoreFor(ids)} />
          <Button label="Clear selection" variant="ghost" onClick={() => setSelected(new Set())} />
        </div>
      ) : null}
      <div className={styles.wrap}>
        <table className={styles.table} aria-label="Issues">
          <thead>
            <tr>
              {canTriage ? (
                <th scope="col" className={styles.checkCol}>
                  <Checkbox
                    hideLabel
                    label="Select all on this page"
                    checked={allOnPage}
                    onChange={(on) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set())}
                  />
                </th>
              ) : null}
              <th scope="col">Severity</th>
              <th scope="col">Issue</th>
              <th scope="col" className={styles.lowPriority}>
                First detected
              </th>
              <th scope="col" className={styles.lowPriority}>
                Last detected
              </th>
              <th scope="col">Status</th>
              {canTriage ? <th scope="col">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const status = override[r.id] ?? r.status;
              return (
                <tr key={r.id} className={selected.has(r.id) ? styles.rowSelected : undefined}>
                  {canTriage ? (
                    <td className={styles.checkCol}>
                      <Checkbox
                        hideLabel
                        label={`Select ${r.title} ${r.resourcePath}`}
                        checked={selected.has(r.id)}
                        onChange={(on) => toggle(r.id, on)}
                      />
                    </td>
                  ) : null}
                  <td>
                    <SeverityBadge severity={r.severity} />
                  </td>
                  <td>
                    <div className={styles.title}>
                      <span className={styles.titleLine}>
                        <KindTag kind={r.kind} />
                        <Link href={`/sites/${siteId}/issues/${r.id}`}>{r.title}</Link>
                      </span>
                      <span className={styles.path}>{r.resourcePath}</span>
                    </div>
                  </td>
                  <td className={styles.lowPriority}>
                    <Time iso={r.firstDetectedAt} now={now} />
                  </td>
                  <td className={styles.lowPriority}>
                    <Time iso={r.lastDetectedAt} now={now} />
                  </td>
                  <td>
                    <StatusPill status={status} reopened={r.reopened} />
                  </td>
                  {canTriage ? (
                    <td>
                      <div className={styles.actions}>
                        {status !== 'acknowledged' && status !== 'resolved' ? (
                          <IconButton
                            label={`Acknowledge ${r.resourcePath}`}
                            icon="watchlist"
                            onClick={() => run([r.id], { type: 'acknowledge' }, 'row')}
                          />
                        ) : null}
                        {status !== 'resolved' ? (
                          <IconButton
                            label={`Resolve ${r.resourcePath}`}
                            icon="check"
                            onClick={() => run([r.id], { type: 'resolve' }, 'row')}
                          />
                        ) : null}
                        {status !== 'ignored' ? (
                          <IconButton
                            label={`Ignore ${r.resourcePath}`}
                            icon="close"
                            onClick={() => setIgnoreFor([r.id])}
                          />
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <FormDialog
        isOpen={ignoreFor !== null}
        onOpenChange={(o) => !o && setIgnoreFor(null)}
        title="Ignore these issues"
        description="An ignore rule is saved and visible in Rules. You can remove it later."
      >
        <Select
          label="For how long"
          name="duration"
          value={duration}
          onChange={(v) => setDuration(v as typeof duration)}
          options={[
            { value: '24h', label: '24 hours' },
            { value: '7d', label: '7 days' },
            { value: '30d', label: '30 days' },
            { value: 'forever', label: 'Forever' },
          ]}
        />
        <Select
          label="Apply to"
          name="scope"
          value={scope}
          onChange={(v) => setScope(v as typeof scope)}
          options={[
            { value: 'resource', label: 'This resource only' },
            { value: 'kind', label: 'All issues of this kind' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button label="Cancel" variant="secondary" onClick={() => setIgnoreFor(null)} />
          <Button
            label="Ignore"
            variant="destructive"
            onClick={() => {
              const target = ignoreFor;
              setIgnoreFor(null);
              if (target) void run(target, { type: 'ignore', duration, scope }, 'row');
            }}
          />
        </div>
      </FormDialog>
    </div>
  );
}
