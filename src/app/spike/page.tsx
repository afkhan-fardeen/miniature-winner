import { SeverityBadge } from '@/ui';
import { SpikeClient } from './SpikeClient';

export const metadata = { title: 'Astryx spike' };

export default function SpikePage() {
  return (
    <main style={{ padding: 24, maxWidth: 960, margin: '0 auto' }}>
      <h1>Astryx spike</h1>
      <p>
        Server-rendered badge: <SeverityBadge severity="critical" />
      </p>
      <SpikeClient />
    </main>
  );
}
