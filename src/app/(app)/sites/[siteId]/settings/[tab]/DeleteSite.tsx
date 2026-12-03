'use client';

import { useState } from 'react';
import { Button, FormDialog, FormError, Input } from '@/ui';
import { deleteSiteAction } from '../../../../actions';

export function DeleteSite({ siteId, domain }: { siteId: string; domain: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | undefined>();
  return (
    <>
      <Button label="Delete site" variant="destructive" onClick={() => setOpen(true)} />
      <FormDialog
        isOpen={open}
        onOpenChange={setOpen}
        title={`Delete ${domain}?`}
        description="We'll stop monitoring and remove its history. This cannot be undone."
      >
        <FormError>{error}</FormError>
        <Input
          label={`Type ${domain} to confirm`}
          name="confirm"
          value={typed}
          onChange={setTyped}
          autoComplete="off"
        />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button label="Cancel" variant="secondary" onClick={() => setOpen(false)} />
          <Button
            label="Delete site"
            variant="destructive"
            isDisabled={typed.trim().toLowerCase() !== domain}
            onClick={async () => {
              const r = await deleteSiteAction(siteId, typed);
              if (r?.error) setError(r.error);
            }}
          />
        </div>
      </FormDialog>
    </>
  );
}
