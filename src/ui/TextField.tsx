'use client';

import { TextInput } from '@astryxdesign/core/TextInput';

export function TextField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  description?: string;
  error?: string;
  isRequired?: boolean;
  htmlName?: string;
}) {
  const { error, ...rest } = props;
  return (
    <TextInput
      {...rest}
      {...(error ? { status: { type: 'error' as const, message: error } } : {})}
    />
  );
}
