import type { IssueSeverity } from '@/lib/db/types';
import type { ConditionCode, Finding, SeverityOverrides } from './types';

/**
 * Severity rules (04-engine.md "Severity rules"). `important` = watchlist, homepage or homepage-nav collection.
 * Merchant overrides per condition code win over the table. Volatile SEO fields demote to Info.
 */
export function severityFor(
  f: Pick<Finding, 'code' | 'flags'>,
  important: boolean,
  overrides: SeverityOverrides = {},
): IssueSeverity {
  const o = overrides[f.code];
  if (o) return o;
  if (f.flags?.volatile) return 'info';
  const hi = (a: IssueSeverity, b: IssueSeverity): IssueSeverity => (important ? a : b);
  const code: ConditionCode = f.code;
  switch (code) {
    case 'URL.404':
    case 'URL.5XX':
    case 'URL.TIMEOUT':
    case 'URL.LOOP':
    case 'PRS.GONE':
    case 'RDR.DEST_404':
    case 'RDR.LOOP':
    case 'IMG.NONE':
      return hi('critical', 'warning');
    case 'URL.CHAIN':
    case 'URL.SOFT_404':
    case 'PRS.SITEMAP_ANOMALY':
      return 'warning';
    case 'IMG.MISSING':
      return f.flags?.primaryImage ? hi('critical', 'warning') : hi('warning', 'info');
    case 'RDR.DEST_CHANGED':
    case 'RDR.CHAIN':
    case 'RDR.IRRELEVANT':
      return hi('warning', 'info');
    case 'SEO.ROBOTS':
      return f.flags?.noindex ? hi('critical', 'warning') : hi('warning', 'info');
    case 'SEO.CANONICAL':
      return f.flags?.offDomain ? hi('critical', 'warning') : hi('warning', 'info');
    case 'SEO.TITLE':
    case 'SEO.DESC':
      return hi('warning', 'info');
    case 'SEO.CASE_ONLY':
    case 'PRS.SITEMAP_ONLY_MISSING':
      return 'info';
    case 'SITE.LOCKED':
      return 'warning';
    case 'SITE.UNREACHABLE':
      return 'critical';
  }
}

export const SEVERITY_RANK: Record<IssueSeverity, number> = { info: 0, warning: 1, critical: 2 };
