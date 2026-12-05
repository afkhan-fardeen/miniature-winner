import { NextResponse, type NextRequest } from 'next/server';
import {
  FIXTURE_COOKIE,
  buildAppCsp,
  cspHeaderName,
  hostConfigFromEnv,
  hostKind,
  isFixtureMode,
  isMarketingPath,
  resolveHostRoute,
  isPublicAppPath,
  isSelfAuthenticatedPath,
  safeNext,
} from '@/lib/auth';
import { refreshSession } from '@/lib/auth/supabase-proxy';

/**
 * Next.js 16 proxy (formerly middleware). Responsibilities:
 *  1. host structure: company page on the apex, marketing routes on the marketing host, app routes on the app host
 *     (src/config/brand.ts, decided by resolveHostRoute in src/lib/auth/hosts.ts)
 *  2. per-request nonce CSP for the app (marketing gets a static header policy from next.config.ts)
 *  3. Supabase session refresh and the authentication gate (AUTH-02)
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isSelfAuthenticatedPath(pathname)) return NextResponse.next();

  const cfg = hostConfigFromEnv();
  const kind = hostKind(request.headers.get('host'), cfg);
  const marketing = isMarketingPath(pathname);

  const route = resolveHostRoute(kind, pathname, search, cfg);
  if (route.action === 'rewrite') {
    return NextResponse.rewrite(new URL(`${route.path}${search}`, request.url));
  }
  if (route.action === 'redirect') {
    return NextResponse.redirect(new URL(route.to, request.url), route.status);
  }
  if (marketing) return NextResponse.next();

  // ---- app routes: nonce CSP + session ----
  const nonce = btoa(crypto.randomUUID());
  const csp = buildAppCsp({
    nonce,
    dev: process.env.NODE_ENV !== 'production',
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  let response: NextResponse;
  let signedIn: boolean;
  if (isFixtureMode()) {
    response = NextResponse.next({ request: { headers: requestHeaders } });
    signedIn = Boolean(request.cookies.get(FIXTURE_COOKIE)?.value);
  } else {
    ({ response, signedIn } = await refreshSession(request, requestHeaders));
  }

  const decorate = (r: NextResponse) => {
    r.headers.set(cspHeaderName(), csp);
    r.headers.set('Cache-Control', 'no-store');
    return r;
  };

  if (!signedIn && !isPublicAppPath(pathname)) {
    if (pathname.startsWith('/api/')) {
      return decorate(NextResponse.json({ error: 'unauthorized' }, { status: 401 }));
    }
    const login = new URL('/login', request.url);
    login.searchParams.set('next', safeNext(`${pathname}${search}`));
    return decorate(NextResponse.redirect(login));
  }
  if (signedIn && (pathname === '/login' || pathname === '/signup')) {
    return decorate(NextResponse.redirect(new URL('/onboarding', request.url)));
  }
  return decorate(response);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)',
  ],
};
