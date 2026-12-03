import { Badge } from '@astryxdesign/core/Badge';

export type Severity = 'critical' | 'warning' | 'info';

const MAP = { critical: 'error', warning: 'warning', info: 'info' } as const;
const LABEL = { critical: 'Critical', warning: 'Warning', info: 'Info' } as const;

/** Colour reinforces; the text label always carries the meaning (07-ux.md, Severity). */
export function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge variant={MAP[severity]} label={LABEL[severity]} />;
}
