import { brand } from '@/config/brand';
import Link from 'next/link';
import { EmptyState, LinkButton, Logo } from '@/ui';

export default function NotFound() {
  return (
    <main
      id="main"
      style={{ minBlockSize: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}
    >
      <div style={{ display: 'grid', gap: 24, inlineSize: 'min(100%, 560px)' }}>
        <Link
          href="/"
          aria-label={`${brand.productName} home`}
          style={{ color: 'var(--kw-ink)', justifySelf: 'center' }}
        >
          <Logo size={30} />
        </Link>
        <h1 tabIndex={-1} data-page-title style={{ margin: 0, fontSize: 28, textAlign: 'center' }}>
          Page not found
        </h1>
        <EmptyState
          illustration="notfound"
          title="This page was removed or you don't have access"
          action={<LinkButton href="/sites">Go to your sites</LinkButton>}
        >
          Check the link, or return to your sites.
        </EmptyState>
      </div>
    </main>
  );
}
