'use client';

import { useState } from 'react';
import { Banner, Button, Input, Switch, useNotify } from '@/ui';
import type { NotificationPrefs } from '@/app/_data';
import { savePrefsAction, sendTestEmailAction } from '../../../actions';

type Level = 'critical' | 'warning' | 'info' | 'daily' | 'weekly';
const ROWS: { key: Level; label: string; description: string }[] = [
  {
    key: 'critical',
    label: 'Critical alerts',
    description: 'Sent immediately when a Critical issue is confirmed.',
  },
  { key: 'warning', label: 'Warning alerts', description: 'Batched per scan.' },
  {
    key: 'info',
    label: 'Info alerts',
    description: 'Metadata updates and other low-impact changes.',
  },
  { key: 'daily', label: 'Daily summary', description: 'Counts, new and resolved issues, top 5.' },
  { key: 'weekly', label: 'Weekly summary', description: 'Trend and unresolved ageing.' },
];

export function PrefsForm({ initial }: { initial: NotificationPrefs }) {
  const [prefs, setPrefs] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [recipient, setRecipient] = useState('');
  const notify = useNotify();

  const save = async (next: NotificationPrefs, changed: string, previous: NotificationPrefs) => {
    setPrefs(next);
    setError(null);
    try {
      const r = await savePrefsAction(next, changed);
      if (!r.ok) throw new Error(r.message);
    } catch {
      setPrefs(previous); // revert the toggle on failure
      setError("We couldn't save your settings. Check your connection and try again.");
    }
  };

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {error ? <Banner status="error" title={error} /> : null}
      {ROWS.map((r) => (
        <Switch
          key={r.key}
          label={r.label}
          description={r.description}
          checked={prefs[r.key]}
          onChange={(on) => save({ ...prefs, [r.key]: on }, r.key, prefs)}
        />
      ))}
      <p style={{ color: 'var(--color-text-secondary, #555)' }}>
        To avoid floods, we send at most one alert per issue within a cooldown window. The cooldown
        is set by the plan and is read-only.
      </p>
      <h2 style={{ fontSize: 16, margin: '8px 0 0' }}>Recipients</h2>
      <ul>
        {prefs.recipients.map((email) => (
          <li key={email} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {email}
            <Button
              label={`Remove ${email}`}
              variant="ghost"
              isDisabled={prefs.recipients.length <= 1}
              onClick={() =>
                save(
                  { ...prefs, recipients: prefs.recipients.filter((x) => x !== email) },
                  'recipients',
                  prefs,
                )
              }
            />
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const v = recipient.trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
            setError('Enter a valid email address.');
            return;
          }
          if (prefs.recipients.includes(v)) return;
          setRecipient('');
          void save({ ...prefs, recipients: [...prefs.recipients, v] }, 'recipients', prefs);
        }}
        style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}
      >
        <Input
          label="Add a recipient"
          name="recipient"
          type="email"
          value={recipient}
          onChange={setRecipient}
          autoComplete="email"
        />
        <Button type="submit" label="Add recipient" />
      </form>
      <div>
        <Button
          label="Send test email"
          onClick={async () => {
            const r = await sendTestEmailAction();
            notify(r.message, r.ok ? 'info' : 'error');
          }}
        />
      </div>
    </div>
  );
}
