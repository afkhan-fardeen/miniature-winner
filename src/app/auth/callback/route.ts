import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '@/lib/auth';
import { createSupabaseServer } from '@/lib/auth/supabase-server';
import { ensureOrg } from '@/lib/auth/org';

export const dynamic = 'force-dynamic';

/** Magic link, email confirmation and recovery land here with a PKCE `code`. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const next = safeNext(searchParams.get('next'), '/onboarding');
  const expired = searchParams.get('error_code') === 'otp_expired';
  const fail = () =>
    NextResponse.redirect(
      new URL(`/verify-email?status=${expired ? 'expired' : 'invalid'}`, request.url),
    );
  if (!code) return fail();
  try {
    const supabase = await createSupabaseServer();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.session) return fail();
    await ensureOrg(data.session.access_token, data.session.user.email ?? '');
  } catch {
    return fail();
  }
  return NextResponse.redirect(new URL(next, request.url));
}
