/**
 * Fixture mode lets the UI build and run with no live credentials (local dev, Playwright smoke).
 * It is refused on Vercel production and never turns on implicitly.
 */
export function isFixtureMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.KLYROO_UI_FIXTURES === '1' && env.VERCEL_ENV !== 'production';
}

export function isSupabaseConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** Cookie that carries the fixture-mode session. Only read when isFixtureMode() is true. */
export const FIXTURE_COOKIE = 'kw_fixture_session';
