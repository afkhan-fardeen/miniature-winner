import type { ReactNode } from 'react';
import styles from './ui.module.css';

/** Hoplite chip: neutral rounded pill for tabs, filters and metadata. */
export function Chip({ children }: { children: ReactNode }) {
  return <span className={styles.chip}>{children}</span>;
}

/**
 * Hoplite badge-accent: short mono label on the brand colour for product markers, counts and
 * branded status ("New", "Beta"). Use sparingly; it is never an error or severity signal.
 */
export function BadgeAccent({ children }: { children: ReactNode }) {
  return <span className={styles.badgeAccent}>{children}</span>;
}
