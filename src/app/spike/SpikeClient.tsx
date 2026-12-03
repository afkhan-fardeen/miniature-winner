'use client';

import { useState } from 'react';
import {
  Banner,
  Button,
  ConfirmDialog,
  DataTable,
  SeverityBadge,
  Tabs,
  TextField,
  useNotify,
} from '@/ui';
import styles from './spike.module.css';

const rows = [
  { id: '1', path: '/products/linen-shirt', check: 'PRS', severity: 'critical' as const },
  { id: '2', path: '/collections/sale', check: 'RDR', severity: 'warning' as const },
  { id: '3', path: '/pages/about', check: 'SEO', severity: 'info' as const },
];

export function SpikeClient() {
  const [tab, setTab] = useState('issues');
  const [open, setOpen] = useState(false);
  const [domain, setDomain] = useState('');
  const notify = useNotify();

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <Banner
        status="info"
        title="Phase 0 spike"
        description="Table, dialog, tabs, toast and form."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'issues', label: 'Issues' },
          { value: 'sites', label: 'Sites' },
        ]}
      />
      {tab === 'issues' ? (
        <DataTable
          rows={rows}
          idKey="id"
          columns={[
            { key: 'path', header: 'Path' },
            { key: 'check', header: 'Check' },
            {
              key: 'severity',
              header: 'Severity',
              render: (r) => <SeverityBadge severity={r.severity} />,
            },
          ]}
        />
      ) : (
        <p>No sites yet.</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          notify(`Saved ${domain || 'nothing'}`);
        }}
        style={{ display: 'grid', gap: 12, maxWidth: 360 }}
      >
        <TextField
          label="Store domain"
          value={domain}
          onChange={setDomain}
          description="Example: shop.example.com"
          htmlName="domain"
          isRequired
        />
        <Button label="Save" variant="primary" type="submit" />
      </form>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button label="Delete site" variant="destructive" onClick={() => setOpen(true)} />
        <Button label="Show toast" onClick={() => notify('Scan started')} />
      </div>
      <span className={styles.override} data-testid="layer-probe">
        product layer override
      </span>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title="Delete site?"
        description="This removes monitoring data."
        confirmLabel="Delete"
        onConfirm={() => notify('Site deleted')}
      />
    </div>
  );
}
