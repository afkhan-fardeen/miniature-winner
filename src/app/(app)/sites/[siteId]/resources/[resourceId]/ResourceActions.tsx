'use client';

import { useRouter } from 'next/navigation';
import { Button, useNotify } from '@/ui';
import { recheckAction, setWatchlistAction } from '../../../../actions';

export function ResourceActions({
  siteId,
  resourceId,
  isWatchlisted,
  canWatch,
}: {
  siteId: string;
  resourceId: string;
  isWatchlisted: boolean;
  canWatch: boolean;
}) {
  const router = useRouter();
  const notify = useNotify();
  return (
    <>
      {canWatch ? (
        <Button
          label={isWatchlisted ? 'Unpin from watchlist' : 'Pin to watchlist'}
          onClick={async () => {
            const r = await setWatchlistAction(siteId, resourceId, !isWatchlisted, 'resource');
            notify(r.message, r.ok ? 'info' : 'error');
            if (r.ok) router.refresh();
          }}
        />
      ) : null}
      <Button
        label="Re-check now"
        onClick={async () => {
          const r = await recheckAction(siteId, resourceId);
          notify(r.message, r.ok ? 'info' : 'error');
        }}
      />
    </>
  );
}
