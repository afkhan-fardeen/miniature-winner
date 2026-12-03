'use client';

import { Button as AxButton } from '@astryxdesign/core/Button';
import type { MouseEvent } from 'react';

export type ButtonProps = {
  label: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  type?: 'button' | 'submit' | 'reset';
  onClick?: (e: MouseEvent) => void;
  isDisabled?: boolean;
};

export function Button(props: ButtonProps) {
  return <AxButton {...props} />;
}
