'use client';

import { Button, ErrorState } from '@/ui';

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <ErrorState action={<Button label="Try again" onClick={reset} />}>
      Check your connection and try again. If it keeps happening, contact support.
    </ErrorState>
  );
}
