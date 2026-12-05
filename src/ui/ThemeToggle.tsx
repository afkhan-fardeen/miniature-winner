'use client';

import { useEffect, useState } from 'react';
import { Icon, type IconName } from './brand/Icon';
import styles from './ui.module.css';

type Mode = 'system' | 'light' | 'dark';
const OPTIONS: { value: Mode; label: string; icon: IconName }[] = [
  { value: 'system', label: 'System', icon: 'monitor' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
];

function apply(mode: Mode) {
  const el = document.documentElement;
  el.dataset.kwTheme = mode;
  window.dispatchEvent(new CustomEvent('kw-theme', { detail: mode }));
  try {
    localStorage.setItem('kw-theme', mode);
  } catch {
    /* storage blocked: the choice still applies for this visit */
  }
}

/** System / Light / Dark segmented control. Persisted in localStorage. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [mode, setMode] = useState<Mode>('light');
  useEffect(() => {
    const t = document.documentElement.dataset.kwTheme;
    // Reading the DOM after mount avoids a hydration mismatch with the pre-paint script.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode(t === 'dark' || t === 'system' ? t : 'light');
    // Keep several toggles on one page (header and footer) in step.
    const on = (e: Event) => setMode((e as CustomEvent<Mode>).detail);
    window.addEventListener('kw-theme', on);
    return () => window.removeEventListener('kw-theme', on);
  }, []);
  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className={styles.themeToggle}
      data-compact={compact || undefined}
    >
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={mode === o.value}
          aria-label={o.label}
          title={o.label}
          className={styles.themeOpt}
          onClick={() => {
            setMode(o.value);
            apply(o.value);
          }}
        >
          <Icon name={o.icon} size={16} />
          {compact ? null : <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}
