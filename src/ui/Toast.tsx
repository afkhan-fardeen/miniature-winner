'use client';

import { useToast } from '@astryxdesign/core/Toast';
import { Button as AxButton } from '@astryxdesign/core/Button';

export interface NotifyOptions {
  type?: 'info' | 'error';
  /** Optional single action, e.g. Undo. */
  action?: { label: string; onClick: () => void };
  durationMs?: number;
}

/** Returns a function that shows a toast. Toasts use a live region (role=status). */
export function useNotify() {
  const show = useToast();
  return (body: string, opts: NotifyOptions | 'info' | 'error' = {}) => {
    const o: NotifyOptions = typeof opts === 'string' ? { type: opts } : opts;
    show({
      body,
      type: o.type ?? 'info',
      isAutoHide: true,
      ...(o.durationMs ? { autoHideDuration: o.durationMs } : {}),
      ...(o.action
        ? {
            endContent: (
              <AxButton label={o.action.label} variant="ghost" onClick={o.action.onClick} />
            ),
          }
        : {}),
    });
  };
}
