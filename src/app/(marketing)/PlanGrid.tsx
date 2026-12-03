import { PLANS } from '@/app/_data/plans';
import styles from './marketing.module.css';

export function PlanGrid() {
  return (
    <ul className={styles.grid}>
      {Object.values(PLANS).map((p) => (
        <li key={p.tier} className={styles.tile}>
          <h3>{p.name}</h3>
          <p className={styles.price}>
            ${p.priceUsd}
            <span style={{ fontSize: 14, fontWeight: 400 }}> a month</span>
          </p>
          <p>
            {p.maxSites} {p.maxSites === 1 ? 'site' : 'sites'}
            <br />
            {p.maxUrls.toLocaleString('en-GB')} monitored URLs
            <br />
            {p.historyDays}-day history
          </p>
        </li>
      ))}
    </ul>
  );
}
