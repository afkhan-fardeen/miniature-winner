import type { NextConfig } from 'next';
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
      ...['/', '/pricing', '/bot', '/docs/:path*', '/legal/:path*'].map((source) => ({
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

export default nextConfig;
