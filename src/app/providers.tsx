'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { LinkProvider } from '@astryxdesign/core/Link';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

export function Providers({
  children,
  mode,
}: {
  children: ReactNode;
  mode?: 'light' | 'dark' | 'system';
}) {
  return (
    <Theme theme={neutralTheme} mode={mode ?? 'system'}>
      <LinkProvider component={Link}>{children}</LinkProvider>
    </Theme>
  );
}
