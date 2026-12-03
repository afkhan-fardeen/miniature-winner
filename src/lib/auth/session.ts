import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { FIXTURE_COOKIE, isFixtureMode, isSupabaseConfigured } from './mode';
import { createSupabaseServer } from './supabase-server';

export interface AppSession {
  userId: string;
  email: string;
  /** User JWT for RLS-scoped supabase-js calls (createUserClient). Null in fixture mode. */
  accessToken: string | null;
}

/** Fixture-mode cookie value is just the email; it grants nothing outside fixture mode. */
export function fixtureSessionFromCookie(value: string | undefined): AppSession | null {
  if (!value) return null;
  const email = decodeURIComponent(value).slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return null;
  return { userId: 'fixture-user', email, accessToken: null };
}

export const getSession = cache(async (): Promise<AppSession | null> => {
  if (isFixtureMode()) {
    return fixtureSessionFromCookie((await cookies()).get(FIXTURE_COOKIE)?.value);
  }
  if (!isSupabaseConfigured()) return null;
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  const { data: s } = await supabase.auth.getSession();
  return {
    userId: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : '',
    accessToken: s.session?.access_token ?? null,
  };
});

export async function requireSession(next?: string): Promise<AppSession> {
  const s = await getSession();
  if (!s) redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  return s;
}
