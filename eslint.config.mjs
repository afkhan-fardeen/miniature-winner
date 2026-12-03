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
]);
