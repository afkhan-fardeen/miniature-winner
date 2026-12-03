'use client';

import { useToast } from '@astryxdesign/core/Toast';

/** Returns a function that shows a toast. */
export function useNotify() {
  const show = useToast();
  return (body: string, type: 'info' | 'error' = 'info') => show({ body, type, isAutoHide: true });
}
