'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  FIXTURE_COOKIE,
  hostConfigFromEnv,
  isFixtureMode,
  isSupabaseConfigured,
  safeNext,
} from '@/lib/auth';
import { createSupabaseServer } from '@/lib/auth/supabase-server';
import { ensureOrg } from '@/lib/auth/org';
import { allowAuthAttemptDb } from '@/lib/ratelimit';
import { clientIpFrom } from '@/lib/security';
import { track } from '@/app/_data/analytics';

export interface AuthState {
  error?: string;
  message?: string;
  fieldErrors?: { email?: string; password?: string };
  email?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOT_CONFIGURED: AuthState = {
  error: 'Sign-in is not configured in this environment. Set the Supabase environment variables.',
};
/** Default destination after sign-in: /onboarding resumes the wizard (no site yet) or opens the overview (site exists). */
const LANDING = '/onboarding';
const GENERIC_LOGIN_ERROR = 'Email or password is incorrect.';

async function clientIp(): Promise<string> {
  const h = await headers();
  return clientIpFrom((n) => h.get(n));
}

/** Redirect base for auth emails comes from configuration only, never the Host header (SEC-41). */
async function appUrl(): Promise<string> {
  return hostConfigFromEnv().appUrl.replace(/\/+$/, '');
}

function read(form: FormData) {
  return {
    email: String(form.get('email') ?? '')
      .trim()
      .toLowerCase()
      .slice(0, 254),
    password: String(form.get('password') ?? ''),
    next: safeNext(String(form.get('next') ?? ''), LANDING),
    domain: String(form.get('domain') ?? '')
      .trim()
      .slice(0, 253),
  };
}

async function fixtureLogin(email: string) {
  (await cookies()).set(FIXTURE_COOKIE, encodeURIComponent(email), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 8,
  });
}

/** Fixture mode skips the in-memory throttle so repeated test sign-ins from one IP work. */
async function throttled(email: string): Promise<boolean> {
  if (isFixtureMode()) return false;
  return !(await allowAuthAttemptDb(await clientIp(), email));
}

export async function signInWithPassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  const { email, password, next } = read(form);
  const fieldErrors: AuthState['fieldErrors'] = {};
  if (!EMAIL_RE.test(email)) fieldErrors.email = 'Enter a valid email address.';
  if (!password) fieldErrors.password = 'Enter your password.';
  if (fieldErrors.email || fieldErrors.password) return { fieldErrors, email };
  if (await throttled(email)) {
    return { error: 'Too many attempts. Wait a few minutes and try again.', email };
  }
  if (isFixtureMode()) {
    await fixtureLogin(email);
    redirect(next);
  }
  if (!isSupabaseConfigured()) return { ...NOT_CONFIGURED, email };
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) return { error: GENERIC_LOGIN_ERROR, email };
  await ensureOrg(data.session.access_token, email).catch(() => undefined);
  redirect(next);
}

export async function signUp(_prev: AuthState, form: FormData): Promise<AuthState> {
  const { email, password, next, domain } = read(form);
  const fieldErrors: AuthState['fieldErrors'] = {};
  if (!EMAIL_RE.test(email)) fieldErrors.email = 'Enter a valid email address.';
  if (password.length < 10) fieldErrors.password = 'Use at least 10 characters.';
  if (fieldErrors.email || fieldErrors.password) return { fieldErrors, email };
  if (await throttled(email)) {
    return { error: 'Too many attempts. Wait a few minutes and try again.', email };
  }
  // Redundant entry (WCAG 3.3.7): a domain typed on the marketing site flows into the wizard.
  const landing = domain ? `/sites/new?domain=${encodeURIComponent(domain)}` : next;
  if (isFixtureMode()) {
    await fixtureLogin(email);
    track('signup_completed', { method: 'password' });
    redirect(landing);
  }
  if (!isSupabaseConfigured()) return { ...NOT_CONFIGURED, email };
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${await appUrl()}/auth/callback?next=${encodeURIComponent(landing)}`,
    },
  });
  if (error && !/registered|already/i.test(error.message)) {
    return { error: "We couldn't create your account. Try again.", email };
  }
  track('signup_completed', { method: 'password' });
  if (data?.session) {
    await ensureOrg(data.session.access_token, email).catch(() => undefined);
    redirect(landing);
  }
  // Same message whether or not the address already exists (no enumeration).
  redirect('/check-email?kind=confirm');
}

export async function sendMagicLink(_prev: AuthState, form: FormData): Promise<AuthState> {
  const { email, next } = read(form);
  if (!EMAIL_RE.test(email))
    return { fieldErrors: { email: 'Enter a valid email address.' }, email };
  if (await throttled(email)) {
    return { error: 'Too many attempts. Wait a few minutes and try again.', email };
  }
  if (isFixtureMode()) {
    return { message: 'Fixture mode: no email is sent. Use password sign-in.', email };
  }
  if (!isSupabaseConfigured()) return { ...NOT_CONFIGURED, email };
  const supabase = await createSupabaseServer();
  await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${await appUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  redirect('/check-email?kind=magic');
}

export async function requestPasswordReset(_prev: AuthState, form: FormData): Promise<AuthState> {
  const { email } = read(form);
  if (!EMAIL_RE.test(email))
    return { fieldErrors: { email: 'Enter a valid email address.' }, email };
  const generic = {
    message: 'If an account exists for that address, a reset link is on its way.',
    email,
  };
  if (await throttled(email)) return generic;
  if (isFixtureMode() || !isSupabaseConfigured()) return generic;
  const supabase = await createSupabaseServer();
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await appUrl()}/auth/callback?next=/reset-password`,
  });
  redirect('/check-email?kind=reset');
}

export async function updatePassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  const { password } = read(form);
  if (password.length < 10) return { fieldErrors: { password: 'Use at least 10 characters.' } };
  if (isFixtureMode()) redirect(LANDING);
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: "We couldn't update your password. Request a new reset link." };
  redirect(LANDING);
}

export async function signOut(): Promise<void> {
  if (isFixtureMode()) {
    (await cookies()).delete(FIXTURE_COOKIE);
  } else if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServer();
    await supabase.auth.signOut();
  }
  redirect('/login');
}
