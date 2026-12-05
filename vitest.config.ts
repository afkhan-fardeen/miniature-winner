import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: [
      'tests/unit/**/*.test.ts',
      'tests/integration/**/*.test.ts',
      'src/**/*.test.{ts,tsx}',
    ],
    environment: 'node',
    // Quality gates from 09-testing.md. Only applied with `vitest run --coverage`, which needs the
    // dev dependency @vitest/coverage-v8 (not installed yet; see docs/testing/README.md).
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts'],
      thresholds: {
        lines: 75,
        branches: 70,
        'src/lib/{engine,fetcher,security}/**/*.ts': { lines: 90, branches: 85 },
      },
    },
  },
});
