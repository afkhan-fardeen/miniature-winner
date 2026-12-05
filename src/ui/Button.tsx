import Link from 'next/link';
import type { MouseEvent } from 'react';
import styles from './ui.module.css';

export type ButtonProps = {
  label: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive' | 'link';
  size?: 'sm' | 'md' | 'lg';
  type?: 'button' | 'submit' | 'reset';
  onClick?: (e: MouseEvent) => void;
  isDisabled?: boolean;
  isLoading?: boolean;
  /** Renders an anchor instead of a button. */
  href?: string;
};

/** Native button with brand styling. Loading keeps the label and announces busy state. */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  type = 'button',
  onClick,
  isDisabled,
  isLoading,
  href,
}: ButtonProps) {
  const cls = [
    styles.btn,
    styles[`btn_${variant}`],
    size === 'sm' ? styles.btnSm : size === 'lg' ? styles.btnLg : '',
  ].join(' ');
  if (href && !isDisabled) {
    return (
      <Link href={href} className={cls}>
        {label}
      </Link>
    );
  }
  return (
    <button
      type={type}
      className={cls}
      onClick={onClick}
      disabled={isDisabled || isLoading}
      aria-busy={isLoading || undefined}
    >
      {isLoading ? <span className={styles.spinner} aria-hidden /> : null}
      {label}
    </button>
  );
}
