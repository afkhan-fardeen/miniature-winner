'use client';

import { Button as AxButton } from '@astryxdesign/core/Button';
import type { MouseEvent } from 'react';

export type ButtonProps = {
  label: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  type?: 'button' | 'submit' | 'reset';
  onClick?: (e: MouseEvent) => void;
  isDisabled?: boolean;
  isLoading?: boolean;
  /** Renders an anchor instead of a button. */
  href?: string;
};

export function Button({ size, ...rest }: ButtonProps) {
  // Our size names map onto Astryx sizes; unknown values fall back to the default.
  return <AxButton {...rest} {...(size ? ({ size } as object) : {})} />;
}
