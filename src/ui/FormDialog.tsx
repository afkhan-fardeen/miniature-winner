'use client';

import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { ReactNode } from 'react';

export function FormDialog({
  isOpen,
  onOpenChange,
  title,
  description,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} purpose="form">
      <DialogHeader title={title} subtitle={description} onOpenChange={onOpenChange} />
      <div style={{ display: 'grid', gap: 12, padding: 16 }}>{children}</div>
    </Dialog>
  );
}
