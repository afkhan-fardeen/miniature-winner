'use client';

import { useFormStatus } from 'react-dom';
import { useId, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Icon, type IconName } from './brand/Icon';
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
  enterKeyHint,
  autoCapitalize,
  spellCheck,
  placeholder,
  maxLength,
  validate,
}: {
  label: string;
  name: string;
  /** Inline validation on blur; return a message or undefined. Server errors still win. */
  validate?: (value: string) => string | undefined;
  type?: 'text' | 'email' | 'password' | 'search';
  defaultValue?: string;
  value?: string;
  onChange?: (v: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  autoComplete?: string;
  inputMode?: 'text' | 'email' | 'search' | 'url' | 'numeric' | 'tel' | 'decimal';
  enterKeyHint?: 'done' | 'go' | 'next' | 'search' | 'send';
  autoCapitalize?: 'none' | 'off' | 'sentences' | 'words';
  spellCheck?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  const id = useId();
  const [local, setLocal] = useState<string | undefined>();
  const shown = error ?? local;
  const describedBy = [hint ? `${id}-hint` : '', shown ? `${id}-err` : '']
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
        onChange={(e) => {
          onChange?.(e.target.value);
          if (local && validate) setLocal(validate(e.target.value));
        }}
        onBlur={validate ? (e) => setLocal(validate(e.target.value)) : undefined}
        required={required}
        autoComplete={autoComplete}
        inputMode={inputMode}
        enterKeyHint={enterKeyHint}
        autoCapitalize={autoCapitalize}
        spellCheck={spellCheck}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-invalid={shown ? true : undefined}
        aria-describedby={describedBy || undefined}
      />
      {shown ? (
        <span id={`${id}-err`} className={styles.error}>
          <Icon
            name="critical"
            size={15}
            strokeWidth={2}
            style={{ flex: 'none', marginBlockStart: 2 }}
          />
          {shown}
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
  hideLabel,
}: {
  label: string;
  hideLabel?: boolean;
  name?: string;
  value?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={styles.row} style={{ minBlockSize: hideLabel ? 32 : 44, gap: 10 }}>
      <input
        type="checkbox"
        name={name}
        value={value}
        className={styles.check}
        {...(checked !== undefined ? { checked } : { defaultChecked })}
        onChange={onChange ? (e) => onChange(e.target.checked) : undefined}
        disabled={disabled}
      />
      <span className={hideLabel ? styles.srOnly : undefined}>{label}</span>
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
      <Icon
        name="critical"
        size={16}
        strokeWidth={2}
        style={{ flex: 'none', marginBlockStart: 2 }}
      />
      <span>{children}</span>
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
          className={`${styles.btn} ${styles.btn_secondary}`}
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
          <Icon name={copied ? 'check' : 'copy'} size={15} strokeWidth={2} />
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

/** Icon-only button. `label` is the accessible name and the tooltip. */
export function IconButton({
  label,
  icon,
  onClick,
  variant = 'ghost',
}: {
  label: string;
  icon: IconName;
  onClick?: () => void;
  variant?: 'ghost' | 'secondary';
}) {
  return (
    <button
      type="button"
      className={`${styles.iconBtn} ${variant === 'secondary' ? styles.btn_secondary : ''}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon name={icon} size={16} strokeWidth={2} />
    </button>
  );
}
