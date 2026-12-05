'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './brand/Icon';
import styles from './mobile.module.css';

/**
 * Bottom sheet on phones, centred dialog from 640 px up. Built on the native <dialog> so the browser
 * provides the focus trap, Escape to close and an inert background; the backdrop closes it on tap.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  id,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Sticky action row (for example Apply filters). */
  footer?: ReactNode;
  id?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      id={id}
      className={styles.sheet}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open ? (
        <div className={styles.sheetBody}>
          <span className={styles.grab} aria-hidden />
          <div className={styles.sheetHead}>
            <h2 className={styles.sheetTitle}>{title}</h2>
            <button type="button" className={styles.sheetClose} onClick={onClose}>
              <Icon name="close" size={18} />
              <span className={styles.srOnly}>Close</span>
            </button>
          </div>
          <div className={styles.sheetScroll}>{children}</div>
          {footer ? <div className={styles.sheetFoot}>{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
