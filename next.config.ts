import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';
import { COMMON_SECURITY_HEADERS, buildMarketingCsp, cspHeaderName } from './src/lib/auth/csp';
import { hostConfigFromEnv } from './src/lib/auth/hosts';

const dev = process.env.NODE_ENV !== 'production';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      // Every response (05-security.md, HTTP security headers). The app CSP is set per request in src/proxy.ts.
      { source: '/:path*', headers: [...COMMON_SECURITY_HEADERS] },
      // Static marketing site: header-only CSP, no nonce.
      ...[
        '/',
        '/pricing',
        '/bot',
        '/security',
        '/how-monitoring-works',
        '/scan',
        '/_company',
        '/docs/:path*',
        '/legal/:path*',
      ].map((source) => ({
        source,
        headers: [
          {
            key: cspHeaderName(),
            value: buildMarketingCsp({ dev, appUrl: hostConfigFromEnv().appUrl }),
          },
        ],
      })),
    ];
  },
};

/**
 * Source maps are uploaded to Sentry only when SENTRY_AUTH_TOKEN is present (CI or Vercel build); otherwise the config
 * is returned untouched, so local builds and previews never contact Sentry. Runtime reporting is gated by the DSN in
 * src/lib/observability (no DSN means Sentry.init is never called).
 */
export default process.env.SENTRY_AUTH_TOKEN
  ? withSentryConfig(nextConfig, {
      ...(process.env.SENTRY_ORG ? { org: process.env.SENTRY_ORG } : {}),
      ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: !process.env.CI,
      widenClientFileUpload: true,
    })
  : nextConfig;
