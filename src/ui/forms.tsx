'use client';

import { useFormStatus } from 'react-dom';
import { useId, useState, type ReactNode } from 'react';
import { Button } from './Button';
import styles from './ui.module.css';

/** Native input: visible label, error linked via aria-describedby (A11Y-08), password-manager friendly. */
export function Input({
  label,
  name,
  type = 'text',
  defaultValue,
  value,
  onChange,
  error,
  hint,
  required,
  autoComplete,
  inputMode,
  placeholder,
  maxLength,
}: {
  label: string;
  name: string;
  type?: 'text' | 'email' | 'password' | 'search';
  defaultValue?: string;
  value?: string;
  onChange?: (v: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  autoComplete?: string;
  inputMode?: 'text' | 'email' | 'search' | 'url';
  placeholder?: string;
  maxLength?: number;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-err` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {hint ? (
        <span id={`${id}-hint`} className={styles.hint}>
          {hint}
        </span>
      ) : null}
      <input
        id={id}
        name={name}
        type={type}
        className={styles.input}
        {...(value !== undefined ? { value } : { defaultValue })}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        required={required}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
      />
      {error ? (
        <span id={`${id}-err`} className={styles.error}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function Select({
  label,
  name,
  options,
  defaultValue,
  value,
  onChange,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <select
        id={id}
        name={name}
        {...(value !== undefined ? { value } : { defaultValue })}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        className={styles.select}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Checkbox({
  label,
  name,
  value,
  checked,
  defaultChecked,
  onChange,
  disabled,
}: {
  label: string;
  name?: string;
  value?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={styles.row} style={{ minBlockSize: 44, gap: 10 }}>
      <input
        type="checkbox"
        name={name}
        value={value}
        className={styles.check}
        {...(checked !== undefined ? { checked } : { defaultChecked })}
        onChange={onChange ? (e) => onChange(e.target.checked) : undefined}
        disabled={disabled}
      />
      <span>{label}</span>
    </label>
  );
}

/** Switch = checkbox with role=switch; accessible name from the visible label. */
export function Switch({
  label,
  description,
  name,
  defaultChecked,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  name?: string;
  defaultChecked?: boolean;
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className={styles.switchRow}>
      <div>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {description ? <div className={styles.hint}>{description}</div> : null}
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        name={name}
        className={styles.switch}
        {...(checked !== undefined ? { checked } : { defaultChecked })}
        onChange={onChange ? (e) => onChange(e.target.checked) : undefined}
        disabled={disabled}
      />
    </div>
  );
}

export function SubmitButton({
  label,
  pendingLabel,
  variant = 'primary',
}: {
  label: string;
  pendingLabel?: string;
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost';
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant={variant}
      label={pending ? (pendingLabel ?? label) : label}
      isDisabled={pending}
    />
  );
}

/** Error summary shown on submit; moves no focus itself but is announced (role=alert). */
export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <div role="alert" className={styles.error} style={{ fontSize: 14 }}>
      {children}
    </div>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.field}>
      <span className={styles.label}>{label}</span>
      <div className={styles.copy}>
        <pre className={styles.copyValue} tabIndex={0} aria-label={label}>
          {value}
        </pre>
        <button
          type="button"
          className={styles.copyBtn}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <span role="status" className={styles.srOnly}>
        {copied ? `${label} copied` : ''}
      </span>
    </div>
  );
}

/** Dialog hosting a form body. Focus trap and return come from the Astryx Dialog. */
export { FormDialog } from './FormDialog';
