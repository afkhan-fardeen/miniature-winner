import { EmptyState, LinkButton } from '@/ui';

export default function NotFound() {
  return (
    <main style={{ padding: 24, maxInlineSize: 640, marginInline: 'auto' }}>
      <h1 tabIndex={-1} data-page-title style={{ fontSize: 24 }}>
        Page not found
      </h1>
      <EmptyState
        title="This page was removed or you don't have access"
        action={<LinkButton href="/sites">Go to your sites</LinkButton>}
      >
        Check the link, or return to your sites.
      </EmptyState>
    </main>
  );
}
