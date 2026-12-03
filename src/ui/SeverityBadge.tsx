import styles from './ui.module.css';

export type Severity = 'critical' | 'warning' | 'info';
export type IssueStatus = 'new' | 'open' | 'acknowledged' | 'resolved' | 'ignored';

const LABEL = { critical: 'Critical', warning: 'Warning', info: 'Info' } as const;

/** Distinct icon shape per severity (octagon, triangle, circle); colour only reinforces the text label. */
function SeverityIcon({ severity }: { severity: Severity }) {
  const common = {
    width: 14,
    height: 14,
    viewBox: '0 0 16 16',
    'aria-hidden': true,
    focusable: false,
  } as const;
  if (severity === 'critical') {
    return (
      <svg {...common}>
        <path d="M5 1h6l4 4v6l-4 4H5l-4-4V5z" fill="currentColor" />
      </svg>
    );
  }
  if (severity === 'warning') {
    return (
      <svg {...common}>
        <path d="M8 1.5l7 12.5H1z" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6.5" fill="currentColor" />
    </svg>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`${styles.badge} ${styles[`sev_${severity}`]}`}>
      <SeverityIcon severity={severity} />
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
  return <span className={styles.kind}>{kind.toUpperCase()}</span>;
}
