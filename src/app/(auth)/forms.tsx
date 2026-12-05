'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Banner, FormError } from '@/ui';
import { AuthField } from './AuthField';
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

const checkEmail = (v: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())
    ? undefined
    : 'Enter an email like name@example.com.';
const checkNewPassword = (v: string) =>
  v.length >= 10 ? undefined : `Use at least 10 characters (${v.length} so far).`;
const checkPassword = (v: string) => (v ? undefined : 'Enter your password.');

function Notice({ state }: { state: AuthState }) {
  if (state.message) return <Banner status="success" title={state.message} />;
  return state.error ? <FormError>{state.error}</FormError> : null;
}

/** Submit button that keeps its label and shows a busy label only on the button that was pressed. */
function Submit({
  label,
  pendingLabel,
  variant = 'primary',
  formAction,
  active = true,
  onPress,
  noValidate,
}: {
  label: string;
  pendingLabel: string;
  variant?: 'primary' | 'secondary';
  formAction?: (fd: FormData) => void;
  active?: boolean;
  onPress?: () => void;
  noValidate?: boolean;
}) {
  const { pending } = useFormStatus();
  const busy = pending && active;
  return (
    <button
      type="submit"
      className={`kw-btn ${variant === 'primary' ? 'kw-btn-primary' : 'kw-btn-secondary'} ${styles.block}`}
      formAction={formAction}
      formNoValidate={noValidate}
      onClick={onPress}
      aria-disabled={pending || undefined}
      aria-busy={busy || undefined}
      disabled={pending}
    >
      {busy ? pendingLabel : label}
    </button>
  );
}

function LoginButtons({ mlAction }: { mlAction: (fd: FormData) => void }) {
  const [last, setLast] = useState<'pw' | 'ml'>('pw');
  return (
    <>
      <Submit
        label="Sign in"
        pendingLabel="Signing in"
        active={last === 'pw'}
        onPress={() => setLast('pw')}
      />
      <div className={styles.or}>or</div>
      <Submit
        label="Email me a sign-in link"
        pendingLabel="Sending link"
        variant="secondary"
        formAction={mlAction}
        active={last === 'ml'}
        onPress={() => setLast('ml')}
        noValidate
      />
    </>
  );
}

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [pw, pwAction] = useActionState(signInWithPassword, initial);
  const [ml, mlAction] = useActionState(sendMagicLink, initial);
  const email = pw.email ?? ml.email;
  return (
    <form action={pwAction} className={styles.form} noValidate>
      <input type="hidden" name="next" value={next} />
      {notice ? <Banner status="error" title={notice} /> : null}
      <Notice state={pw} />
      <Notice state={ml} />
      <AuthField
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        defaultValue={email}
        error={pw.fieldErrors?.email ?? ml.fieldErrors?.email}
        validate={checkEmail}
        required
      />
      <AuthField
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        error={pw.fieldErrors?.password}
        validate={checkPassword}
        labelAside={
          <Link href="/forgot-password" className={styles.aside}>
            Forgot password?
          </Link>
        }
      />
      <LoginButtons mlAction={mlAction} />
    </form>
  );
}

export function SignupForm({ next, domain }: { next: string; domain?: string }) {
  const [s, action] = useActionState(signUp, initial);
  return (
    <form action={action} className={styles.form} noValidate>
      <input type="hidden" name="next" value={next} />
      {domain ? <input type="hidden" name="domain" value={domain} /> : null}
      {domain ? (
        <p className={styles.domainNote}>
          Setting up monitoring for <strong>{domain}</strong>.
        </p>
      ) : null}
      <Notice state={s} />
      <AuthField
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        defaultValue={s.email}
        error={s.fieldErrors?.email}
        validate={checkEmail}
        required
      />
      <AuthField
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters. A password manager works well here."
        error={s.fieldErrors?.password}
        validate={checkNewPassword}
        required
      />
      <Submit label="Create account" pendingLabel="Creating account" />
      <p className={styles.terms}>
        By creating an account you agree to the <Link href="/legal/terms">terms</Link> and{' '}
        <Link href="/legal/privacy">privacy policy</Link>.
      </p>
    </form>
  );
}

export function ForgotForm() {
  const [s, action] = useActionState(requestPasswordReset, initial);
  return (
    <form action={action} className={styles.form} noValidate>
      <Notice state={s} />
      <AuthField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={s.email}
        error={s.fieldErrors?.email}
        validate={checkEmail}
        required
      />
      <Submit label="Send reset link" pendingLabel="Sending" />
    </form>
  );
}

export function ResetForm() {
  const [s, action] = useActionState(updatePassword, initial);
  return (
    <form action={action} className={styles.form} noValidate>
      <Notice state={s} />
      <AuthField
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters."
        error={s.fieldErrors?.password}
        validate={checkNewPassword}
        required
      />
      <Submit label="Update password" pendingLabel="Updating" />
    </form>
  );
}
