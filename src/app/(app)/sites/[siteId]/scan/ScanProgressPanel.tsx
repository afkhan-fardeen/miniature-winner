'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Banner, Card, EmptyState, Icon, KindTag, LinkButton, Stack } from '@/ui';
import styles from '../../../panels.module.css';
import { scanProgressAction } from '../../../actions';
import type { ScanProgress } from '@/app/_data';

/** What each engine stage covers, so progress is explained in the product's own check kinds. */
const STAGE_INFO: Record<string, { kinds: string[]; note: string }> = {
  discover: { kinds: [], note: 'Reading your sitemap and product feed' },
  pages: { kinds: ['URL', 'PRS', 'RDR'], note: 'Broken pages, missing products, redirects' },
  images: { kinds: ['IMG'], note: 'Missing or broken images' },
  seo: { kinds: ['SEO'], note: 'Titles, descriptions and canonicals' },
};

const MARK = {
  pending: 'Waiting',
  running: 'In progress',
  done: 'Done',
  failed: 'Failed',
} as const;

/** Overall percent from real counts (falls back to finished stages before totals are known). */
function overall(p: ScanProgress): number {
  if (p.state === 'done') return 100;
  const ranSum = p.stages.reduce((a, st) => a + st.count, 0);
  const totalSum = p.stages.reduce((a, st) => a + (st.total ?? 0), 0);
  const stageDone = p.stages.filter((st) => st.status === 'done').length;
  return totalSum > 0
    ? Math.min(99, Math.round((ranSum / totalSum) * 100))
    : Math.round((stageDone / (p.stages.length || 1)) * 100);
}

export function ScanProgressPanel({ siteId, initial }: { siteId: string; initial: ScanProgress }) {
  const [p, setP] = useState(initial);
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [stale, setStale] = useState(false);
  const [best, setBest] = useState(0);

  // Poll every 2 seconds while the tab is visible, until done. A failed poll keeps the last good view.
  useEffect(() => {
    if (p.state === 'done') return;
    let busy = false;
    const poll = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const next = await scanProgressAction(siteId);
        if (next) {
          setP(next);
          setBest((b) => Math.max(b, overall(next)));
          setUpdatedAt(Date.now());
          setStale(false);
        }
      } catch {
        setStale(true);
      } finally {
        busy = false;
      }
    };
    const id = setInterval(poll, 2000);
    const vis = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [siteId, p.state]);

  // One-second clock so "elapsed" and "updated" tick between polls.
  useEffect(() => {
    if (p.state === 'done') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [p.state]);

  const running = p.stages.find((st) => st.status === 'running');
  const announce =
    p.state === 'done'
      ? `Scan complete. ${p.issuesFound} issues found.`
      : running
        ? `${running.label}: ${running.count} so far`
        : '';

  const elapsed =
    p.elapsedSeconds + (p.state === 'done' ? 0 : Math.floor((now - updatedAt) / 1000));
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  // Overall progress from real counts; never moves backwards when discovery adds more checks.
  const pct = p.state === 'done' ? 100 : Math.max(best, overall(p));
  const sinceUpdate = Math.max(0, Math.floor((now - updatedAt) / 1000));
  const idleFor =
    p.lastActivityAgoS === null || p.lastActivityAgoS === undefined
      ? null
      : p.lastActivityAgoS + sinceUpdate;
  const waiting = p.state !== 'done' && (idleFor === null ? elapsed > 90 : idleFor > 120);
  const failed = p.stages.some((st) => st.status === 'failed');
  return (
    <Stack>
      {p.slow ? (
        <Banner
          status="info"
          title="Scanning slowly to be polite to your store"
          description="Your store asked us to slow down, so this takes a little longer."
        />
      ) : null}
      {failed ? (
        <Banner
          status="error"
          title="Part of the scan failed"
          description="We will retry automatically. You can leave this page."
        />
      ) : null}
      {waiting ? (
        <Banner
          status="info"
          title="Waiting for the next check cycle"
          description="Checks start once a minute. If nothing has moved for a few minutes, press Run scan on the Overview page or contact support."
        />
      ) : null}
      {stale ? (
        <Banner
          status="info"
          title="Reconnecting"
          description="We lost contact for a moment. Retrying automatically."
        />
      ) : null}
      {p.state === 'not_started' && p.stages.length === 0 ? (
        <Card>
          <EmptyState title="The first scan has not started" illustration="scanning">
            Monitoring starts after the scan service is connected. Check back soon.
          </EmptyState>
        </Card>
      ) : (
        <Card title="Progress">
          <div className={styles.scanHead}>
            <span className={styles.scanBig}>{pct}%</span>
            <span className={styles.muted}>
              {p.state === 'done' ? null : (
                <span className={styles.live}>
                  <span className={styles.liveDot} aria-hidden /> Live, updated {sinceUpdate}s ago
                </span>
              )}{' '}
              Elapsed {mins}:{String(secs).padStart(2, '0')}. Issues found so far: {p.issuesFound}.
            </span>
          </div>
          <div className={styles.bar} aria-hidden>
            <div className={styles.barFill} style={{ inlineSize: `${pct}%` }} />
          </div>
          <ol className={styles.rows}>
            {p.stages.map((s) => (
              <li key={s.key} className={styles.stage}>
                <span
                  className={`${styles.dot} ${s.status === 'running' ? styles.dotRunning : s.status === 'done' ? styles.dotDone : s.status === 'failed' ? styles.dotFailed : ''}`}
                  aria-hidden
                >
                  {s.status === 'done' ? (
                    <Icon name="check" size={13} strokeWidth={2.5} />
                  ) : s.status === 'failed' ? (
                    <Icon name="close" size={12} strokeWidth={2.5} />
                  ) : s.status === 'running' ? (
                    <Icon name="refresh" size={12} strokeWidth={2.25} />
                  ) : null}
                </span>
                <span className={styles.stageText}>
                  {s.label}
                  {STAGE_INFO[s.key] ? (
                    <small className={styles.muted}>
                      {STAGE_INFO[s.key]!.kinds.map((k) => (
                        <KindTag key={k} kind={k as 'URL'} />
                      ))}{' '}
                      {STAGE_INFO[s.key]!.note}
                    </small>
                  ) : null}
                </span>
                <span className={styles.stageState}>
                  {s.total && s.status !== 'pending' ? `${s.count} / ${s.total}` : MARK[s.status]}
                </span>
                {s.total ? (
                  <span className={styles.miniBar} aria-hidden>
                    <span
                      className={styles.miniFill}
                      style={{
                        inlineSize: `${Math.min(100, Math.round((s.count / s.total) * 100))}%`,
                      }}
                    />
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
          {p.state !== 'done' ? (
            <p className={styles.muted}>
              {p.running ?? 0} running, {p.queued ?? 0} queued.
            </p>
          ) : null}
          {p.recent && p.recent.length > 0 ? (
            <>
              <h3 className={styles.nextTitle}>Latest checks</h3>
              <ul className={styles.feed} aria-label="Latest checks">
                {p.recent.map((r, i) => (
                  <li key={`${r.kind}-${r.path}-${i}`} className={styles.feedRow}>
                    <KindTag kind={r.kind as 'URL'} />
                    <span className={styles.feedPath}>{r.path}</span>
                    <span
                      className={
                        r.outcome === 'ok'
                          ? styles.feedOk
                          : r.outcome === 'error'
                            ? styles.muted
                            : styles.feedBad
                      }
                    >
                      {r.outcome === 'ok'
                        ? 'OK'
                        : r.outcome === 'suspect'
                          ? 'Suspect'
                          : r.outcome === 'fail'
                            ? 'Failed'
                            : 'Could not check'}
                    </span>
                    <span className={styles.muted}>{Math.max(0, r.agoS + sinceUpdate)}s ago</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <div role="status" aria-live="polite" className="kw-sr-only">
            {announce}
          </div>
        </Card>
      )}
      {p.state === 'done' ? (
        <Card title="Scan complete">
          <div className={styles.doneBox}>
            <p style={{ margin: 0 }}>
              We checked your store and found {p.issuesFound}{' '}
              {p.issuesFound === 1 ? 'issue' : 'issues'} to review.
            </p>
            <LinkButton href={`/sites/${siteId}/overview`} primary>
              Go to Overview
            </LinkButton>
          </div>
          <h3 className={styles.nextTitle}>What happens next</h3>
          <ul className={styles.next}>
            <li>
              <Icon name="refresh" size={18} />
              <span>
                <strong>Monitoring runs on its own.</strong> Pages, images, redirects and SEO are
                re-checked on your plan schedule.
              </span>
            </li>
            <li>
              <Icon name="mail" size={18} />
              <span>
                <strong>Critical problems email you.</strong>{' '}
                <a href={`/sites/${siteId}/notifications?tab=preferences`}>Choose what you get</a>.
              </span>
            </li>
            <li>
              <Icon name="pin" size={18} />
              <span>
                <strong>Pin what must stay live.</strong>{' '}
                <a href={`/sites/${siteId}/watchlist`}>Edit your watchlist</a> so failures there are
                always Critical.
              </span>
            </li>
            <li>
              <Icon name="user" size={18} />
              <span>
                <strong>Bring your team.</strong>{' '}
                <Link href="/settings/organisation">Invite a teammate</Link> to share triage.
              </span>
            </li>
          </ul>
        </Card>
      ) : (
        <p className={styles.muted}>
          You can leave this page. We will email you when the scan is done.
        </p>
      )}
    </Stack>
  );
}
