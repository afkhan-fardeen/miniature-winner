'use client';

import { useActionState } from 'react';
import { FormError, Input, SubmitButton } from '@/ui';
import { addSiteAction, type FormState } from '../../actions';

export function AddSiteForm({ initialDomain, usage }: { initialDomain: string; usage?: string }) {
  const [state, action] = useActionState<FormState, FormData>(addSiteAction, {});
  return (
    <form action={action} style={{ display: 'grid', gap: 14, maxInlineSize: 480 }} noValidate>
      <FormError>{state.error}</FormError>
      <Input
        label="Store domain"
        name="domain"
        defaultValue={initialDomain}
        hint={`Example: shop.example.com. We remove the protocol and path for you.${usage ? ` ${usage}.` : ''}`}
        autoComplete="url"
        inputMode="url"
        required
        error={state.error ? 'Check the domain and try again.' : undefined}
      />
      <SubmitButton label="Continue" pendingLabel="Checking domain" />
    </form>
  );
}
