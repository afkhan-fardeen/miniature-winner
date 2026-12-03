'use client';

import { useState } from 'react';
import { Button, useNotify } from '@/ui';
import { runScanNowAction } from '../../../actions';

export function RunScanButton({ siteId }: { siteId: string }) {
  const [busy, setBusy] = useState(false);
  const notify = useNotify();
  return (
    <Button
      label={busy ? 'Starting scan' : 'Run scan now'}
      isDisabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await runScanNowAction(siteId);
          notify(r.message, r.ok ? 'info' : 'error');
        } catch {
          notify("We couldn't start a scan. Try again.", 'error');
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
