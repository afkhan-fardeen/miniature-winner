'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, Button, Card, CopyField, Icon, PanelTabs, Stack } from '@/ui';
import styles from './verify.module.css';
import { checkVerificationAction, type VerifyState } from '../../../actions';

const AUTO_MS = 10_000;
const AUTO_WINDOW_MS = 5 * 60_000;

export function VerifyPanel({
  siteId,
  isMyshopify,
  dns,
  metaSnippet,
}: {
  siteId: string;
  isMyshopify: boolean;
  dns: { name: string; type: string; value: string };
  metaSnippet: string;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<'dns' | 'meta'>(isMyshopify ? 'meta' : 'dns');
  const [state, setState] = useState<VerifyState>({ status: 'idle', message: '' });
  const [busy, setBusy] = useState(false);
  const [autoOn, setAutoOn] = useState(true);
  const [startedAt] = useState(() => Date.now());

  const check = useCallback(
    async (m: 'dns' | 'meta') => {
      setBusy(true);
      try {
        const r = await checkVerificationAction(siteId, m);
        setState(r);
        if (r.status === 'verified') router.push(`/sites/${siteId}/watchlist/setup`);
      } catch {
        setState({ status: 'error', message: "We couldn't run the check. Try again." });
      } finally {
        setBusy(false);
      }
    },
    [siteId, router],
  );

  // Automatic re-check every 10 seconds for 5 minutes, then manual only.
  useEffect(() => {
    if (!autoOn || state.status === 'verified') return;
    const id = setInterval(() => {
      if (Date.now() - startedAt > AUTO_WINDOW_MS) {
        setAutoOn(false);
        return;
      }
      void check(method);
    }, AUTO_MS);
    return () => clearInterval(id);
  }, [autoOn, method, state.status, check, startedAt]);

  const dnsTab = (
    <Stack>
      <p>Add this TXT record at your DNS provider, then press Check now.</p>
      <CopyField label="Record name" value={dns.name} />
      <CopyField label="Record type" value={dns.type} />
      <CopyField label="Record value" value={dns.value} />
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
          defaultValue={method}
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
            {state.message}
            {!state.message && autoOn ? 'We re-check every 10 seconds for 5 minutes.' : ''}
            {!autoOn && state.status !== 'verified'
              ? ' Automatic checks stopped. Press Check now after you add the record.'
              : ''}
          </span>
        </div>
        <Button
          label={busy ? 'Checking' : 'Check now'}
          variant="primary"
          onClick={() => check(method)}
          isDisabled={busy}
        />
      </div>
    </Stack>
  );
}
