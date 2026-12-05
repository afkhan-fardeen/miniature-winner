'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { Banner, Button, Card, Icon, Input, SeverityBadge } from '@/ui';
import {
  readPublicScanAction,
  runPublicScanAction,
  type ScanFailure,
  type ScanOutcome,
} from './actions';
import styles from './scan.module.css';

const FAILURES: Record<ScanFailure, { title: string; body: string; tone: 'error' | 'warning' }> = {
  invalid_domain: {
    title: "That doesn't look like a store domain",
    body: 'Enter the address customers visit, for example shop.example.com. We remove the protocol and path for you.',
    tone: 'error',
  },
  denied: {
    title: "We can't scan that domain",
    body: 'This free scan only covers Shopify storefronts. Government, education and very large platform domains are not scanned.',
    tone: 'error',
  },
  captcha_required: {
    title: 'We need to check you are not a bot',
    body: 'Reload the page and try again. If this keeps happening, email support and we will run the scan for you.',
    tone: 'warning',
  },
  rate_limited_ip: {
    title: "You've used today's free scans",
    body: 'Free scans are limited to 3 per day from one network. Create an account to monitor your store continuously with no scan limit.',
    tone: 'warning',
  },
  rate_limited_domain: {
    title: 'This domain was scanned a moment ago',
    body: 'We run one fresh scan per domain every 10 minutes. Try again shortly.',
    tone: 'warning',
  },
  busy: {
    title: 'Scanner is busy',
    body: 'Lots of stores are being scanned right now. Wait a minute and try again.',
    tone: 'warning',
  },
  not_shopify: {
    title: "This doesn't look like a Shopify store",
    body: 'We could not find Shopify signals on the homepage. Check the domain, or use your store primary domain rather than a landing page host.',
    tone: 'error',
  },
  blocked: {
    title: 'The store asked scanners to stay out',
    body: 'Its robots.txt or bot protection blocks us, so we did not scan it. If it is your store, create an account and verify ownership to monitor it.',
    tone: 'warning',
  },
  unreachable: {
    title: "We couldn't reach this domain",
    body: 'The site did not answer in time. Check the spelling, make sure the store is not password protected, then try again.',
    tone: 'error',
  },
  failed: {
    title: 'The scan failed',
    body: 'Something went wrong on our side. Try again in a minute.',
    tone: 'error',
  },
  unavailable: {
    title: 'Free scans are paused',
    body: 'The scanner is not available right now. Create an account to monitor your store instead.',
    tone: 'warning',
  },
  not_found: {
    title: 'This result has expired',
    body: 'Scan results are kept for 24 hours. Run a new scan to see the latest state of your store.',
    tone: 'warning',
  },
};

const STAGES = [
  'Checking your storefront',
  'Finding pages in your sitemap',
  'Checking up to 50 pages',
  'Writing your summary',
];

function retryText(s?: number): string {
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.ceil((s % 3600) / 60);
  return h ? `Try again in about ${h} h ${m} min.` : `Try again in about ${m} min.`;
}

export function ScanRunner({
  initialDomain,
  scanId,
  appUrl,
}: {
  initialDomain: string;
  scanId?: string | undefined;
  appUrl: string;
}) {
  const [domain, setDomain] = useState(initialDomain);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [running, setRunning] = useState(Boolean(scanId));
  const [elapsed, setElapsed] = useState(0);
  const [, startTransition] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  const run = useCallback((d: string) => {
    if (!d.trim()) return;
    setRunning(true);
    setElapsed(0);
    setOutcome(null);
    startTransition(async () => {
      try {
        const o = await runPublicScanAction(d);
        setOutcome(o);
      } catch {
        setOutcome({ ok: false, error: 'failed' });
      } finally {
        setRunning(false);
        setTimeout(() => heading.current?.focus(), 50);
      }
    });
  }, []);

  // Arrive with ?domain= (from the home page or an email): start straight away. /scan/[id] re-reads a stored result.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (scanId) {
      void readPublicScanAction(scanId)
        .then(setOutcome)
        .catch(() => setOutcome({ ok: false, error: 'failed' }))
        .finally(() => setRunning(false));
    } else if (initialDomain) {
      const t = setTimeout(() => run(initialDomain), 0);
      return () => clearTimeout(t);
    }
  }, [scanId, initialDomain, run]);

  const stage = Math.min(STAGES.length - 1, Math.floor(elapsed / 6));
  const r = outcome?.ok ? outcome.result : null;
  const host = r?.domain ?? domain;
  const signup = `${appUrl}/signup?domain=${encodeURIComponent(host.trim())}`;

  return (
    <div className={styles.flow}>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          run(domain);
        }}
        noValidate
      >
        <Input
          label="Store domain"
          name="domain"
          value={domain}
          onChange={setDomain}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="shop.example.com"
          required
        />
        <Button
          type="submit"
          label={running ? 'Scanning' : 'Scan my store'}
          isLoading={running}
          size="lg"
        />
      </form>

      {running ? (
        <Card title="Scanning">
          <ol className={styles.stages} aria-label="Scan progress">
            {STAGES.map((s, i) => (
              <li key={s} data-state={i < stage ? 'done' : i === stage ? 'now' : 'next'}>
                <span className={styles.stageDot} aria-hidden>
                  {i < stage ? <Icon name="check" size={12} strokeWidth={2.5} /> : null}
                </span>
                {s}
              </li>
            ))}
          </ol>
          <p role="status" className={styles.muted}>
            {STAGES[stage]}. {elapsed}s elapsed. This usually takes under 40 seconds. Keep this page
            open.
          </p>
        </Card>
      ) : null}

      {outcome && !outcome.ok ? (
        <div role="alert" className={styles.fail}>
          <Banner
            status={FAILURES[outcome.error].tone}
            title={FAILURES[outcome.error].title}
            description={`${FAILURES[outcome.error].body} ${retryText(outcome.retryAfterSeconds)}`.trim()}
          />
          {outcome.error === 'rate_limited_ip' ||
          outcome.error === 'blocked' ||
          outcome.error === 'unavailable' ? (
            <p>
              <Button href={signup} label="Create an account" />
            </p>
          ) : null}
        </div>
      ) : null}

      {outcome?.ok && r ? (
        <section aria-labelledby="scan-result" className={styles.result}>
          <h2 id="scan-result" tabIndex={-1} ref={heading} className={styles.resultTitle}>
            {r.summary.critical + r.summary.warning === 0
              ? `${r.domain} looks healthy`
              : `We found ${r.summary.critical + r.summary.warning} problems on ${r.domain}`}
          </h2>
          <p className={styles.muted}>
            Checked {r.urlsChecked} of {r.urlsDiscovered} pages found via{' '}
            {r.discovery === 'sitemap'
              ? 'your sitemap'
              : r.discovery === 'products_json'
                ? 'your products feed'
                : 'the homepage'}
            . This is a one-off sample, not monitoring. Results are deleted after 24 hours.
          </p>
          {r.partial ? (
            <Banner
              status="info"
              title="Some pages timed out"
              description="We skipped slow pages to stay polite to your store. Monitoring retries them."
            />
          ) : null}
          <ul className={styles.summary} aria-label="Summary">
            {(
              [
                ['critical', r.summary.critical],
                ['warning', r.summary.warning],
                ['info', r.summary.info],
              ] as const
            ).map(([sev, n]) => (
              <li key={sev}>
                <span className={styles.big}>{n}</span>
                <SeverityBadge severity={sev} />
              </li>
            ))}
            <li>
              <span className={styles.big}>{r.summary.healthy}</span>
              <span className={styles.healthy}>Healthy pages</span>
            </li>
          </ul>
          {r.findings.length ? (
            <Card title="What we found" as="div">
              <ul className={styles.findings}>
                {r.findings.map((f) => (
                  <li key={`${f.path}${f.code}`}>
                    <SeverityBadge severity={f.severity} />
                    <span>
                      <strong>{f.message}</strong>
                      <code>{f.path}</code>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <div className={styles.cta}>
            <div>
              <h3>Catch the next one the minute it happens</h3>
              <p>
                Verify {r.domain} and Klyroo Sentinel checks your whole store around the clock and
                emails you when something breaks. Public pages only, no store access.
              </p>
            </div>
            <Button href={signup} label="Monitor this store" size="lg" />
          </div>
        </section>
      ) : null}
    </div>
  );
}
