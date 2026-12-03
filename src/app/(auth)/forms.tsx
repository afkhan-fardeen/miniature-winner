'use client';

import { useActionState } from 'react';
import { Banner, FormError, Input, SubmitButton } from '@/ui';
import styles from './auth.module.css';
import {
  requestPasswordReset,
  sendMagicLink,
  signInWithPassword,
  signUp,
  updatePassword,
  type AuthState,
} from './actions';

const initial: AuthState = {};

function Notice({ state }: { state: AuthState }) {
  if (state.message) return <Banner status="success" title={state.message} />;
  return state.error ? <FormError>{state.error}</FormError> : null;
}

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [pw, pwAction] = useActionState(signInWithPassword, initial);
  const [ml, mlAction] = useActionState(sendMagicLink, initial);
  return (
    <>
      {notice ? <Banner status="error" title={notice} /> : null}
      <form action={pwAction} className={styles.form} noValidate>
        <input type="hidden" name="next" value={next} />
        <Notice state={pw} />
        <Input
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          defaultValue={pw.email}
          error={pw.fieldErrors?.email}
          required
        />
        <Input
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={pw.fieldErrors?.password}
          required
        />
        <SubmitButton label="Sign in" pendingLabel="Signing in" />
      </form>
      <form
        action={mlAction}
        className={styles.form}
        noValidate
        aria-label="Email me a sign-in link"
      >
        <input type="hidden" name="next" value={next} />
        <Notice state={ml} />
        <Input
          label="Email for a magic link"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={ml.email}
          error={ml.fieldErrors?.email}
          required
        />
        <SubmitButton label="Email me a sign-in link" variant="secondary" pendingLabel="Sending" />
      </form>
    </>
  );
}

export function SignupForm({ next, domain }: { next: string; domain?: string }) {
  const [s, action] = useActionState(signUp, initial);
  return (
    <form action={action} className={styles.form} noValidate>
      <input type="hidden" name="next" value={next} />
      {domain ? <input type="hidden" name="domain" value={domain} /> : null}
      <Notice state={s} />
      <Input
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        defaultValue={s.email}
        error={s.fieldErrors?.email}
        required
      />
      <Input
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters. A password manager works well here."
        error={s.fieldErrors?.password}
        required
      />
      <SubmitButton label="Create account" pendingLabel="Creating account" />
    </form>
  );
}

export function ForgotForm() {
  const [s, action] = useActionState(requestPasswordReset, initial);
  return (
    <form action={action} className={styles.form} noValidate>
      <Notice state={s} />
      <Input
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={s.email}
        error={s.fieldErrors?.email}
        required
      />
      <SubmitButton label="Send reset link" pendingLabel="Sending" />
    </form>
  );
}

export function ResetForm() {
  const [s, action] = useActionState(updatePassword, initial);
  return (
    <form action={action} className={styles.form} noValidate>
      <Notice state={s} />
      <Input
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        error={s.fieldErrors?.password}
        required
      />
      <SubmitButton label="Update password" pendingLabel="Updating" />
    </form>
  );
}
