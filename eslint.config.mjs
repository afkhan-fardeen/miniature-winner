import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'docs/**',
  ]),
  {
    // Astryx is confined to the wrapper layer (07-ux.md, Component wrapping strategy).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/ui/**', 'src/app/providers.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@astryxdesign/*', '@astryxdesign/**'],
              message:
                'Import UI from "@/ui". Astryx is allowed only in src/ui and src/app/providers.tsx.',
            },
            { group: ['@stylexjs/*'], message: 'StyleX is allowed only in src/ui.' },
          ],
        },
      ],
    },
  },
  {
    // All outbound HTTP to monitored hosts goes through the SSRF-safe fetcher (05-security.md).
    // Raw fetch, undici, http and https are banned elsewhere in src. Internal self-calls need an explicit eslint-disable with a reason.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/fetcher/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='fetch']",
          message: 'Use safeFetch from "@/lib/fetcher" for outbound requests (SSRF guard).',
        },
        {
          selector: "CallExpression[callee.object.name='globalThis'][callee.property.name='fetch']",
          message: 'Use safeFetch from "@/lib/fetcher" for outbound requests (SSRF guard).',
        },
        {
          selector: 'ImportDeclaration[source.value=/^(node:)?(https?|http2)$|^undici$/]',
          message: 'Raw http, https and undici are allowed only in src/lib/fetcher.',
        },
        {
          selector: 'ImportExpression[source.value=/^(node:)?(https?|http2)$|^undici$/]',
          message: 'Raw http, https and undici are allowed only in src/lib/fetcher.',
        },
      ],
    },
  },
]);
