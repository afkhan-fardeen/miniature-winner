'use client';

import { useEffect, useState } from 'react';
import { Banner, Card, LinkButton } from '@/ui';
import { scanProgressAction } from '../../../actions';
import type { ScanProgress } from '@/app/_data';

const MARK = {
  pending: 'Waiting',
  running: 'In progress',
  done: 'Done',
  failed: 'Failed',
} as const;

export function ScanProgressPanel({ siteId, initial }: { siteId: string; initial: ScanProgress }) {
  const [p, setP] = useState(initial);

  // Poll every 3 seconds until done.
  useEffect(() => {
    if (p.state === 'done') return;
    const id = setInterval(async () => {
      try {
        const next = await scanProgressAction(siteId);
        if (next) setP(next);
      } catch {
        /* keep last good progress */
      }
    }, 3000);
    return () => clearInterval(id);
  }, [siteId, p.state]);

  const running = p.stages.find((st) => st.status === 'running');
  const announce =
    p.state === 'done'
      ? `Scan complete. ${p.issuesFound} issues found.`
      : running
        ? `${running.label}: ${running.count} so far`
        : '';

  const mins = Math.floor(p.elapsedSeconds / 60);
  const secs = p.elapsedSeconds % 60;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {p.slow ? (
        <Banner
          status="info"
          title="Scanning slowly to be polite to your store"
          description="Your store asked us to slow down, so this takes a little longer."
        />
      ) : null}
      {p.state === 'not_started' && p.stages.length === 0 ? (
        <Banner
          status="warning"
          title="The first scan has not started"
          description="Monitoring starts after the scan service is connected. Check back soon."
        />
      ) : null}
      <Card title="Progress">
        <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 10 }}>
          {p.stages.map((s) => (
            <li key={s.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <span>{s.label}</span>
              <span>
                {MARK[s.status]}
                {s.count ? ` (${s.count})` : ''}
              </span>
            </li>
          ))}
        </ol>
        <p>
          Elapsed {mins}:{String(secs).padStart(2, '0')}. Issues found so far: {p.issuesFound}.
        </p>
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            inlineSize: 1,
            blockSize: 1,
            overflow: 'hidden',
            clipPath: 'inset(50%)',
          }}
        >
          {announce}
        </div>
      </Card>
      {p.state === 'done' ? (
        <Card title="Scan complete">
          <p>We checked your store and found {p.issuesFound} issues to review.</p>
          <LinkButton href={`/sites/${siteId}/overview`} primary>
            Go to Overview
          </LinkButton>
        </Card>
      ) : (
        <p>You can leave this page. We will email you when the scan is done.</p>
      )}
    </div>
  );
}
