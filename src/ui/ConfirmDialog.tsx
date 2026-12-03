'use client';

import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Button } from './Button';

export function ConfirmDialog({
  isOpen,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} purpose="form">
      <DialogHeader title={title} subtitle={description} onOpenChange={onOpenChange} />
      <div style={{ display: 'flex', gap: 8, padding: 16, justifyContent: 'flex-end' }}>
        <Button label="Cancel" variant="secondary" onClick={() => onOpenChange(false)} />
        <Button
          label={confirmLabel}
          variant="destructive"
          onClick={() => {
            onConfirm();
            onOpenChange(false);
          }}
        />
      </div>
    </Dialog>
  );
}
