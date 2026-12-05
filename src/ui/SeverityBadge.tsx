import { CHECK_KIND_ICON, Icon } from './brand/Icon';
import styles from './ui.module.css';

export type Severity = 'critical' | 'warning' | 'info';
export type IssueStatus = 'new' | 'open' | 'acknowledged' | 'resolved' | 'ignored';

const LABEL = { critical: 'Critical', warning: 'Warning', info: 'Info' } as const;

/** Distinct icon shape per severity (octagon, triangle, circle); colour only reinforces the text label. */
export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`${styles.badge} ${styles[`sev_${severity}`]}`}>
      <Icon name={severity} size={14} strokeWidth={2} />
      <span className={styles.srOnly}>Severity: </span>
      {LABEL[severity]}
    </span>
  );
}

const STATUS_LABEL: Record<IssueStatus, string> = {
  new: 'New',
  open: 'Open',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
  ignored: 'Ignored',
};

export function StatusPill({ status, reopened }: { status: IssueStatus; reopened?: boolean }) {
  return (
    <span className={`${styles.badge} ${styles.status} ${styles[`st_${status}`]}`}>
      <span className={styles.srOnly}>Status: </span>
      {STATUS_LABEL[status]}
      {reopened ? ' (reopened)' : ''}
    </span>
  );
}

export function KindTag({ kind }: { kind: string }) {
  const icon = CHECK_KIND_ICON[kind.toUpperCase()];
  return (
    <span className={styles.kind}>
      {icon ? <Icon name={icon} size={12} strokeWidth={2} /> : null}
      {kind.toUpperCase()}
    </span>
  );
}
