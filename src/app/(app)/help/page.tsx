import { brand } from '@/config/brand';
import type { Metadata } from 'next';
import { Card, Icon, PageHeader, Stack, type IconName } from '@/ui';
import styles from '../panels.module.css';

export const metadata: Metadata = { title: 'Help' };

const TOPICS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'shield',
    title: 'Verify your domain',
    body: 'Add a DNS TXT record or a meta tag so we can confirm you own the store. See the verification guide on the marketing site.',
  },
  {
    icon: 'search',
    title: 'What we access',
    body: 'Sentinel only reads public pages. We never ask for store access and never see orders or customers.',
  },
  {
    icon: 'mail',
    title: 'Contact',
    body: `Email ${brand.supportEmail} and include the site domain. We reply within one working day.`,
  },
];

export default function HelpPage() {
  return (
    <>
      <PageHeader title="Help" description="Short answers and where to go next." />
      <Stack>
        <div className={styles.helpGrid}>
          {TOPICS.map((t) => (
            <Card key={t.title} as="div">
              <div className={styles.helpCard}>
                <span className={styles.helpIcon}>
                  <Icon name={t.icon} size={20} />
                </span>
                <h2>{t.title}</h2>
                <p>{t.body}</p>
              </div>
            </Card>
          ))}
        </div>
        <Card title="Keyboard">
          <ul className={styles.rows}>
            <li>
              <span>Open the command palette</span>
              <span>
                <kbd>Ctrl</kbd> <kbd>K</kbd>
              </span>
            </li>
            <li>
              <span>Jump to Overview, Issues or Watchlist</span>
              <span>
                <kbd>g</kbd> then <kbd>o</kbd>, <kbd>i</kbd> or <kbd>w</kbd>
              </span>
            </li>
            <li>
              <span>Show all shortcuts</span>
              <span>
                <kbd>?</kbd>
              </span>
            </li>
          </ul>
        </Card>
      </Stack>
    </>
  );
}
