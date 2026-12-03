'use client';

import { useRouter } from 'next/navigation';
import { Button, useNotify } from '@/ui';
import { setWatchlistAction } from '../../../actions';

export function UnpinButton({
  siteId,
  resourceId,
  path,
}: {
  siteId: string;
  resourceId: string;
  path: string;
}) {
  const router = useRouter();
  const notify = useNotify();
  return (
    <Button
      label={`Unpin ${path}`}
      variant="ghost"
      onClick={async () => {
        const r = await setWatchlistAction(siteId, resourceId, false, 'watchlist');
        notify(r.message, r.ok ? 'info' : 'error');
        if (r.ok) router.refresh();
      }}
    />
  );
}
