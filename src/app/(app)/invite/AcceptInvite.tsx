'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, FormError, Time } from '@/ui';
import { acceptInviteAction } from '../members-actions';

export function AcceptInvite({
  token,
  orgName,
  role,
  roleCopy,
  expiresAt,
}: {
  token: string;
  orgName: string;
  role: string;
  roleCopy: string;
  expiresAt: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div style={{ display: 'grid', gap: 16, maxInlineSize: 520 }}>
      <h2 style={{ margin: 0, fontWeight: 400, fontSize: 24 }}>
        Join {orgName} as {role}
      </h2>
      <p style={{ margin: 0 }}>{roleCopy}</p>
      <p style={{ margin: 0, color: 'var(--kw-ink-3)', fontSize: 14 }}>
        This invitation expires <Time iso={expiresAt} />.
      </p>
      <FormError>{error}</FormError>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button
          label="Accept invitation"
          isLoading={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              const r = await acceptInviteAction(token);
              if (r.ok) router.push('/sites');
              else
                setError(
                  "We couldn't accept this invitation. It may have expired. Ask for a new one.",
                );
            } catch {
              setError("We couldn't reach the server. Check your connection and try again.");
            }
            setBusy(false);
          }}
        />
        <Button label="Not now" variant="secondary" href="/sites" />
      </div>
    </div>
  );
}
