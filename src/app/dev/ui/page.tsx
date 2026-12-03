import { notFound } from 'next/navigation';
import {
  Banner,
  Card,
  DiffView,
  EmptyState,
  ErrorState,
  KindTag,
  LoadingBlock,
  Meter,
  PageHeader,
  SeverityBadge,
  StatCard,
  StatGrid,
  StatusPill,
  StepList,
} from '@/ui';

export const dynamic = 'force-dynamic';

/** Component gallery for visual tests. Blocked in production unless KLYROO_DEV_GALLERY=1. */
export default function DevUi() {
  if (process.env.NODE_ENV === 'production' && process.env.KLYROO_DEV_GALLERY !== '1') notFound();
  return (
    <main
      style={{ padding: 24, display: 'grid', gap: 16, maxInlineSize: 900, marginInline: 'auto' }}
    >
      <PageHeader
        title="Component gallery"
        description="Severity, status, states and layout primitives."
      />
      <StepList
        steps={['Add domain', 'Verify ownership', 'Choose watchlist', 'First scan']}
        current={1}
      />
      <Card title="Badges">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <SeverityBadge severity="critical" />
          <SeverityBadge severity="warning" />
          <SeverityBadge severity="info" />
          <StatusPill status="new" />
          <StatusPill status="resolved" />
          <KindTag kind="seo" />
        </div>
      </Card>
      <StatGrid>
        <StatCard label="Active issues" value={7} hint="Down 2" />
        <StatCard label="Critical" value={2} />
      </StatGrid>
      <Meter label="Monitored URLs" value={450} max={500} />
      <DiffView before="Old title" after="New title" />
      <Banner status="warning" title="Needs attention" description="One monitor errored." />
      <EmptyState title="No open issues">Last checked 4 minutes ago.</EmptyState>
      <ErrorState />
      <LoadingBlock rows={2} />
    </main>
  );
}
