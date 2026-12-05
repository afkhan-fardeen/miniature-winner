'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './ui.module.css';

/** WAI-ARIA tabs (roving tabindex, arrow keys, Home/End). Astryx TabList renders no tab roles (phase0). */
export function PanelTabs({
  tabs,
  defaultValue,
  label,
  onValueChange,
  value: controlled,
}: {
  tabs: { value: string; label: string; content: ReactNode }[];
  defaultValue?: string;
  label: string;
  onValueChange?: (value: string) => void;
  /** Controlled selection; omit for an uncontrolled tab set. */
  value?: string;
}) {
  const [inner, setValueState] = useState(defaultValue ?? tabs[0]?.value ?? '');
  const value = controlled ?? inner;
  const setValue = (v: string) => {
    setValueState(v);
    onValueChange?.(v);
  };
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent, i: number) => {
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowRight'
        ? i === last
          ? 0
          : i + 1
        : e.key === 'ArrowLeft'
          ? i === 0
            ? last
            : i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    e.preventDefault();
    const t = tabs[next];
    if (t) setValue(t.value);
    refs.current[next]?.focus();
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        className={styles.row}
        style={{ gap: 4, marginBlockEnd: 12 }}
      >
        {tabs.map((t, i) => (
          <button
            key={t.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            type="button"
            id={`${base}-tab-${t.value}`}
            aria-selected={value === t.value}
            aria-controls={`${base}-panel-${t.value}`}
            tabIndex={value === t.value ? 0 : -1}
            onClick={() => setValue(t.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={`${styles.linkButton} ${value === t.value ? styles.linkButtonPrimary : ''}`}
            style={{ cursor: 'pointer', font: 'inherit', fontWeight: 500 }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div
          key={t.value}
          role="tabpanel"
          id={`${base}-panel-${t.value}`}
          aria-labelledby={`${base}-tab-${t.value}`}
          hidden={value !== t.value}
          tabIndex={0}
        >
          {value === t.value ? t.content : null}
        </div>
      ))}
    </div>
  );
}
