import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, LinkButton, PageHeader, Time } from '@/ui';
import { getServices } from '@/app/_data';
import styles from './sites.module.css';

export const metadata: Metadata = { title: 'Sites' };

export default async function SitesPage() {
  const { repo } = await getServices('/sites');
  const [sites, billing] = await Promise.all([
    repo.listSites(),
    repo.getBilling().catch(() => null),
  ]);
  const atLimit = billing ? sites.length >= billing.plan.maxSites : false;
  return (
    <>
      <PageHeader
        title="Sites"
        description={
          billing
            ? `${sites.length} of ${billing.plan.maxSites} sites on the ${billing.plan.name} plan.`
            : undefined
        }
        actions={
          atLimit ? (
            <LinkButton href="/settings/billing">Upgrade for more sites</LinkButton>
          ) : (
            <LinkButton href="/sites/new" primary>
              Add site
            </LinkButton>
          )
        }
      />
      {sites.length === 0 ? (
        <EmptyState
          illustration="empty"
          title="No sites yet"
          action={
            <LinkButton href="/sites/new" primary>
              Add your first site
            </LinkButton>
          }
        >
          Add your store domain, prove it is yours, and we start monitoring.
        </EmptyState>
      ) : (
        <ul className={styles.grid} aria-label="Monitored sites">
          {sites.map((s) => {
            const pending = s.status === 'pending_verification';
            const tone = pending ? styles.dotWarn : s.criticalIssues > 0 ? styles.dotBad : '';
            return (
              <li key={s.id} className={styles.site}>
                <div className={styles.head}>
                  <span className={styles.fav} aria-hidden>
                    {s.domain[0]}
                  </span>
                  <div style={{ minInlineSize: 0 }}>
                    <Link
                      className={styles.domain}
                      href={pending ? `/sites/${s.id}/verify` : `/sites/${s.id}/overview`}
                    >
                      {s.domain}
                    </Link>
                    <span className={styles.state}>
                      <span className={`${styles.dot} ${tone}`} aria-hidden />
                      {pending
                        ? 'Waiting for verification'
                        : s.criticalIssues > 0
                          ? 'Monitoring, critical issues'
                          : 'Monitoring'}
                    </span>
                  </div>
                </div>
                <dl className={styles.nums}>
                  <div>
                    <dt>Open issues</dt>
                    <dd>{s.openIssues}</dd>
                  </div>
                  <div>
                    <dt>Last scan</dt>
                    <dd style={{ fontSize: 16, lineHeight: '30px' }}>
                      <Time iso={s.lastScanAt} />
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
