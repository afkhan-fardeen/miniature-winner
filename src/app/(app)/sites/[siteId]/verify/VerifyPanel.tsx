'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, Button, Card, CopyField, Icon, PanelTabs, Select, Stack } from '@/ui';
import styles from './verify.module.css';
import { AUTO_MAX_ATTEMPTS, AUTO_MAX_MS, agoText, reasonCopy } from './reasons';
import { checkVerificationAction, type VerifyState } from '../../../actions';

const PROVIDERS: Record<string, { label: string; hint: string }> = {
  other: {
    label: 'Another provider',
    hint: 'Open your domain DNS settings, add a record of type TXT, paste the name and value below and save. Leave the TTL on automatic or the lowest value.',
  },
  shopify: {
    label: 'Shopify (domain bought through Shopify)',
    hint: 'In Shopify admin open Settings, Domains, your domain, then DNS settings. Choose Add custom record, type TXT, and paste the name and value.',
  },
  cloudflare: {
    label: 'Cloudflare',
    hint: 'Open the domain, then DNS, Records, Add record. Type TXT. Paste the name and value. Cloudflare changes apply within a minute.',
  },
  godaddy: {
    label: 'GoDaddy',
    hint: 'Open My Products, DNS next to your domain, Add New Record. Type TXT. GoDaddy wants only the part before your domain in the Name field.',
  },
  namecheap: {
    label: 'Namecheap',
    hint: 'Open Domain List, Manage, Advanced DNS, Add New Record. Type TXT Record. Use the host part only, not the full domain.',
  },
  squarespace: {
    label: 'Squarespace Domains or Google Domains',
    hint: 'Open the domain, DNS, DNS settings, Add record. Type TXT. Paste the host and data values.',
  },
};

const AUTO_MS = 10_000;

export function VerifyPanel({
  siteId,
  isMyshopify,
  dns,
  metaSnippet,
  autoIntervalMs = AUTO_MS,
}: {
  siteId: string;
  isMyshopify: boolean;
  dns: { name: string; type: string; value: string };
  metaSnippet: string;
  /** Only overridden in fixture-mode tests. */
  autoIntervalMs?: number;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<'dns' | 'meta'>(isMyshopify ? 'meta' : 'dns');
  const [state, setState] = useState<VerifyState>({ status: 'idle', message: '' });
  const [busy, setBusy] = useState(false);
  const [autoOn, setAutoOn] = useState(true);
  const [startedAt] = useState(() => Date.now());
  const attempts = useRef(0);
  const inflight = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [provider, setProvider] = useState('other');

  const check = useCallback(
    async (m: 'dns' | 'meta') => {
      if (inflight.current) return;
      inflight.current = true;
      setBusy(true);
      try {
        const r = await checkVerificationAction(siteId, m);
        setState(r);
        if (r.status === 'error') setAutoOn(false);
        if (r.status === 'verified') router.push(`/sites/${siteId}/watchlist/setup`);
      } catch {
        setAutoOn(false);
        setState({ status: 'error', message: "We couldn't run the check. Try again." });
      } finally {
        inflight.current = false;
        setBusy(false);
      }
    },
    [siteId, router],
  );

  // Automatic re-check every 10 seconds, at most 5 times or 3 minutes, then manual only.
  useEffect(() => {
    if (!autoOn || state.status === 'verified') return;
    const id = setInterval(() => {
      if (attempts.current >= AUTO_MAX_ATTEMPTS || Date.now() - startedAt > AUTO_MAX_MS) {
        setAutoOn(false);
        return;
      }
      attempts.current += 1;
      void check(method);
    }, autoIntervalMs);
    return () => clearInterval(id);
  }, [autoOn, method, state.status, check, startedAt, autoIntervalMs]);

  // Keeps "checked 12 seconds ago" honest.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const other = method === 'dns' ? 'meta' : 'dns';
  const switchTo = (m: 'dns' | 'meta') => {
    setMethod(m);
    setState({ status: 'idle', message: '' });
    attempts.current = 0;
    setAutoOn(true);
  };
  const copyInstructions = async () => {
    const text =
      method === 'dns'
        ? `Add a TXT record\nName: ${dns.name}\nType: ${dns.type}\nValue: ${dns.value}`
        : `Add this tag inside <head> of theme.liquid:\n${metaSnippet}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the values are also shown above */
    }
  };
  const failed = state.status === 'missing' || state.status === 'inconclusive';
  const recoverable = failed || state.status === 'error';
  const copy = failed ? reasonCopy(state.reason, method) : null;

  const dnsTab = (
    <Stack>
      <p>Add this TXT record at your DNS provider, then press Check now.</p>
      <Select
        label="Where is your DNS managed?"
        name="provider"
        value={provider}
        onChange={setProvider}
        options={Object.entries(PROVIDERS).map(([value, p]) => ({ value, label: p.label }))}
      />
      <p>{PROVIDERS[provider]?.hint}</p>
      <CopyField label="Record name" value={dns.name} />
      <CopyField label="Record type" value={dns.type} />
      <CopyField label="Record value" value={dns.value} />
      <p>
        DNS changes can take a few minutes, sometimes up to an hour. You can leave this page: we
        keep checking while it is open, and your progress is saved.
      </p>
    </Stack>
  );
  const metaTab = (
    <Stack>
      <p>
        In Shopify, open Online Store, then Themes, then Edit code. Paste this tag inside the head
        of theme.liquid, then save.
      </p>
      <CopyField label="Meta tag" value={metaSnippet} />
      <p>
        Password-protected stores may not show the tag on the password page. If the check fails, use
        DNS instead.
      </p>
    </Stack>
  );

  return (
    <Stack>
      {isMyshopify ? (
        <Banner
          status="info"
          title="This is a myshopify.com domain"
          description="Use the meta tag method. You cannot edit DNS for this domain."
        />
      ) : null}
      <Card>
        <PanelTabs
          label="Verification method"
          tabs={[
            { value: 'dns', label: 'DNS TXT', content: dnsTab },
            { value: 'meta', label: 'Meta tag', content: metaTab },
          ]}
          value={method}
          onValueChange={(v) => setMethod(v === 'meta' ? 'meta' : 'dns')}
        />
      </Card>
      <div
        className={`${styles.live} ${state.status === 'verified' ? styles.liveOk : state.status === 'error' ? styles.liveBad : ''}`}
      >
        <span className={styles.liveIcon} aria-hidden>
          {state.status === 'verified' ? (
            <Icon name="check" size={18} strokeWidth={2.5} />
          ) : busy ? (
            <span className={styles.spin} />
          ) : (
            <span className={styles.beacon} />
          )}
        </span>
        <div className={styles.liveText}>
          <strong>
            {state.status === 'verified'
              ? 'Verified'
              : busy
                ? 'Checking now'
                : autoOn
                  ? 'Waiting for the record'
                  : 'Automatic checks stopped'}
          </strong>
          <span role="status" aria-live="polite">
            {state.status === 'verified'
              ? state.message
              : failed && copy
                ? `${copy.title}. ${copy.body}`
                : state.message ||
                  `We re-check every ${Math.round(autoIntervalMs / 1000)} seconds, up to ${AUTO_MAX_ATTEMPTS} times.`}
            {!autoOn && state.status !== 'verified'
              ? ' Automatic checks have stopped. Press Check now after you fix it.'
              : ''}
          </span>
          {state.checkedAt ? (
            <span className={styles.ago}>Last checked {agoText(now - state.checkedAt)}.</span>
          ) : null}
        </div>
        <Button
          label={busy ? 'Checking' : 'Check now'}
          variant="primary"
          onClick={() => check(method)}
          isDisabled={busy}
        />
      </div>
      {recoverable && !autoOn ? (
        <div className={styles.recover}>
          <Button
            label={`Switch to ${other === 'meta' ? 'the meta tag' : 'the DNS record'}`}
            variant={copy?.suggestSwitch ? 'primary' : 'secondary'}
            onClick={() => switchTo(other)}
          />
          <Button
            label={copied ? 'Copied' : 'Copy instructions'}
            variant="secondary"
            onClick={copyInstructions}
          />
        </div>
      ) : null}
      {state.diagnostics ? (
        <details className={styles.diag}>
          <summary>What we looked for</summary>
          <dl>
            <dt>Host checked</dt>
            <dd>{state.diagnostics.host}</dd>
            <dt>{state.diagnostics.method === 'dns' ? 'TXT record name' : 'Meta tag'}</dt>
            <dd>{state.diagnostics.looked}</dd>
            <dt>Expected value</dt>
            <dd>{state.diagnostics.expected}</dd>
            {state.reason ? (
              <>
                <dt>Result</dt>
                <dd>{state.reason}</dd>
              </>
            ) : null}
          </dl>
        </details>
      ) : null}
    </Stack>
  );
}
