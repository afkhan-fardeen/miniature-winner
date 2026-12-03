'use client';

import { useState } from 'react';
import { Banner, Button, Card, Checkbox, EmptyState, Input } from '@/ui';
import { saveWatchlistAction } from '../../../../actions';
import type { WatchlistCandidate } from '@/app/_data';

export function WatchlistPicker({
  siteId,
  candidates,
  limit,
}: {
  siteId: string;
  candidates: WatchlistCandidate[] | null;
  limit: number;
}) {
  const [selected, setSelected] = useState<Set<string>>(
    new Set(candidates?.filter((c) => c.isWatchlisted).map((c) => c.resourceId)),
  );
  const [q, setQ] = useState('');
  if (candidates === null) {
    return (
      <Banner
        status="warning"
        title="We couldn't read your sitemap"
        description="You can skip this step and add URLs to the watchlist later."
      />
    );
  }
  const shown = candidates.filter((c) => c.path.includes(q.toLowerCase()));
  const atLimit = selected.size >= limit;
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  return (
    <form action={(fd) => saveWatchlistAction(siteId, fd)} style={{ display: 'grid', gap: 16 }}>
      {candidates.length === 0 ? (
        <EmptyState title="No products found in your sitemap">
          You can skip this step and pin URLs later.
        </EmptyState>
      ) : (
        <Card>
          <div
            style={{
              display: 'flex',
              gap: 12,
              flexWrap: 'wrap',
              alignItems: 'end',
              justifyContent: 'space-between',
            }}
          >
            <Input label="Search products" name="q" type="search" value={q} onChange={setQ} />
            <div role="status" aria-live="polite">
              {selected.size} of {limit} selected
            </div>
            <Button
              label="Select first 20"
              onClick={() =>
                setSelected(
                  new Set(candidates.slice(0, Math.min(20, limit)).map((c) => c.resourceId)),
                )
              }
            />
          </div>
          <ul
            style={{
              listStyle: 'none',
              padding: 0,
              margin: '12px 0 0',
              maxBlockSize: 420,
              overflowY: 'auto',
            }}
          >
            {shown.map((c) => {
              const on = selected.has(c.resourceId);
              return (
                <li key={c.resourceId}>
                  <Checkbox
                    label={c.path}
                    name="resource"
                    value={c.resourceId}
                    checked={on}
                    onChange={(v) => toggle(c.resourceId, v)}
                    disabled={!on && atLimit}
                  />
                </li>
              );
            })}
          </ul>
          {atLimit ? (
            <p>You reached the limit of {limit} watchlist URLs. Uncheck one to pick another.</p>
          ) : null}
        </Card>
      )}
      <div style={{ display: 'flex', gap: 12 }}>
        <Button type="submit" variant="primary" label="Save and start first scan" />
        <SkipButton siteId={siteId} />
      </div>
    </form>
  );
}

function SkipButton({ siteId }: { siteId: string }) {
  return (
    <Button
      label="Skip for now"
      variant="ghost"
      onClick={() => {
        const fd = new FormData();
        fd.set('skip', '1');
        void saveWatchlistAction(siteId, fd);
      }}
    />
  );
}
