'use client';

import { useState } from 'react';
import { Button, FormError } from '@/ui';
import type { PlanTier } from '@/app/_data';
import { openPortalAction, startCheckoutAction } from '../../actions';

export function BillingActions({
  plan,
  current,
  portal,
}: {
  plan?: PlanTier;
  current?: boolean;
  portal?: boolean;
}) {
  const [error, setError] = useState<string | undefined>();
  if (current) return <span>Current plan</span>;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <FormError>{error}</FormError>
      <Button
        label={portal ? 'Open billing portal' : 'Choose plan'}
        variant={portal ? 'secondary' : 'primary'}
        onClick={async () => {
          const r = portal
            ? await openPortalAction()
            : plan
              ? await startCheckoutAction(plan)
              : undefined;
          if (r?.error) setError(r.error);
        }}
      />
    </div>
  );
}
