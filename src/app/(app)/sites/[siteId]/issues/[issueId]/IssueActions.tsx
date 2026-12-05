'use client';

import styles from './detail.module.css';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, ConfirmDialog, useNotify, type IssueStatus } from '@/ui';
import type { CheckCode, IssueAction } from '@/app/_data';
import { issueActionsAction, recheckAction, setWatchlistAction } from '../../../../actions';

export function IssueActions({
  siteId,
  issueId,
  resourceId,
  status,
  kind,
  isWatchlisted,
  storefrontUrl,
  canTriage,
  canWatch,
}: {
  siteId: string;
  issueId: string;
  resourceId: string | null;
  status: IssueStatus;
  kind: CheckCode;
  isWatchlisted: boolean;
  storefrontUrl: string;
  canTriage: boolean;
  canWatch: boolean;
}) {
  const router = useRouter();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [ignoreOpen, setIgnoreOpen] = useState(false);

  const act = async (action: IssueAction, label: string) => {
    setBusy(true);
    try {
      const r = await issueActionsAction(siteId, [issueId], action, 'detail');
      if (r.updated === 0) notify("We couldn't update this issue. Try again.", 'error');
      else {
        notify(label);
        router.refresh();
      }
    } catch {
      notify("We couldn't update this issue. Check your connection and try again.", 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label="Issue actions" className={styles.actionBar}>
      <Button label="Open storefront page" href={storefrontUrl} variant="secondary" />
      <Button
        label="Copy URL"
        variant="ghost"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(storefrontUrl);
            notify('URL copied');
          } catch {
            notify("We couldn't copy the URL.", 'error');
          }
        }}
      />
      {resourceId ? (
        <Button
          label="Re-check now"
          variant="secondary"
          isDisabled={busy}
          onClick={async () => {
            const r = await recheckAction(siteId, resourceId);
            notify(r.message, r.ok ? 'info' : 'error');
          }}
        />
      ) : null}
      {canTriage && status !== 'acknowledged' && status !== 'resolved' ? (
        <Button
          label="Acknowledge"
          variant="secondary"
          isDisabled={busy}
          onClick={() => act({ type: 'acknowledge' }, 'Acknowledged')}
        />
      ) : null}
      {canTriage && status !== 'resolved' ? (
        <Button
          label="Resolve"
          variant="primary"
          isDisabled={busy}
          onClick={() =>
            act({ type: 'resolve' }, 'Marked resolved. It reopens if the problem is still there.')
          }
        />
      ) : null}
      {canTriage && status !== 'ignored' ? (
        <Button label="Ignore" variant="ghost" onClick={() => setIgnoreOpen(true)} />
      ) : null}
      {canTriage && (kind === 'RDR' || kind === 'SEO') && status !== 'resolved' ? (
        <Button
          label="Mark expected"
          variant="secondary"
          isDisabled={busy}
          onClick={() =>
            act({ type: 'expected' }, 'Saved as expected. Future identical states raise no issue.')
          }
        />
      ) : null}
      {canWatch && resourceId && !isWatchlisted ? (
        <Button
          label="Pin to watchlist"
          variant="secondary"
          isDisabled={busy}
          onClick={async () => {
            const r = await setWatchlistAction(siteId, resourceId, true, 'issue');
            notify(r.message, r.ok ? 'info' : 'error');
            if (r.ok) router.refresh();
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={ignoreOpen}
        onOpenChange={setIgnoreOpen}
        title="Ignore this issue for 7 days?"
        description="We will not alert about it until then. The rule appears in Rules and you can remove it."
        confirmLabel="Ignore for 7 days"
        onConfirm={() =>
          void act({ type: 'ignore', duration: '7d', scope: 'resource' }, 'Ignored for 7 days')
        }
      />
    </div>
  );
}
