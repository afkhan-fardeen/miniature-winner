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
  const total = p.stages.length || 1;
  const doneCount = p.stages.filter((st) => st.status === 'done').length;
  const pct = p.state === 'done' ? 100 : Math.round((doneCount / total) * 100);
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
                  {MARK[s.status]}
                  {s.count ? ` (${s.count})` : ''}
                </span>
              </li>
            ))}
          </ol>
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
