'use client';

import { useId, useState, type ReactNode } from 'react';
import { Icon } from '@/ui';
import ui from '@/ui/ui.module.css';
import styles from './auth.module.css';

/**
 * Auth form field: visible label, inline validation (on blur, then live), error linked with
 * aria-describedby, and a show/hide toggle for passwords. Server errors win over local ones.
 */
export function AuthField({
  label,
  name,
  type = 'text',
  defaultValue,
  error,
  hint,
  required,
  autoComplete,
  validate,
  labelAside,
}: {
  label: string;
  name: string;
  type?: 'text' | 'email' | 'password';
  defaultValue?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  autoComplete?: string;
  validate?: (value: string) => string | undefined;
  /** Small control aligned with the label, such as "Forgot password?". */
  labelAside?: ReactNode;
}) {
  const id = useId();
  const [local, setLocal] = useState<string | undefined>();
  const [touched, setTouched] = useState(false);
  const [shown, setShown] = useState(false);
  const msg = local ?? error;
  const describedBy = [hint ? `${id}-hint` : '', msg ? `${id}-err` : ''].filter(Boolean).join(' ');
  const isPw = type === 'password';
  return (
    <div className={ui.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={ui.label}>
          {label}
        </label>
        {labelAside}
      </div>
      {hint ? (
        <span id={`${id}-hint`} className={ui.hint}>
          {hint}
        </span>
      ) : null}
      <div className={styles.inputWrap}>
        <input
          id={id}
          name={name}
          type={isPw && shown ? 'text' : type}
          className={`${ui.input} ${isPw ? styles.pwInput : ''}`}
          defaultValue={defaultValue}
          required={required}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={msg ? true : undefined}
          aria-describedby={describedBy || undefined}
          onBlur={
            validate ? (e) => (setTouched(true), setLocal(validate(e.target.value))) : undefined
          }
          onChange={validate && touched ? (e) => setLocal(validate(e.target.value)) : undefined}
        />
        {isPw ? (
          <button
            type="button"
            className={styles.reveal}
            onClick={() => setShown((s) => !s)}
            aria-pressed={shown}
            aria-controls={id}
          >
            {shown ? 'Hide' : 'Show'}
            <span className="kw-sr-only"> password</span>
          </button>
        ) : null}
      </div>
      {msg ? (
        <span id={`${id}-err`} className={ui.error}>
          <Icon
            name="critical"
            size={15}
            strokeWidth={2}
            style={{ flex: 'none', marginBlockStart: 2 }}
          />
          {msg}
        </span>
      ) : null}
    </div>
  );
}
