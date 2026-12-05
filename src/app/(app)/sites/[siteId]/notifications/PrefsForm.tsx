'use client';

import { useState } from 'react';
import { Banner, Button, Card, Input, Stack, Switch, useNotify } from '@/ui';
import styles from '../../../panels.module.css';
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
    <Stack>
      {error ? <Banner status="error" title={error} /> : null}
      <Card title="Alert types">
        <div className={styles.switches}>
          {ROWS.map((r) => (
            <Switch
              key={r.key}
              label={r.label}
              description={r.description}
              checked={prefs[r.key]}
              onChange={(on) => save({ ...prefs, [r.key]: on }, r.key, prefs)}
            />
          ))}
        </div>
        <p className={styles.reassure}>
          To avoid floods, we send at most one alert per issue within a cooldown window. The
          cooldown is set by the plan and is read-only.
        </p>
      </Card>
      <Card title="Recipients">
        <ul className={styles.rows}>
          {prefs.recipients.map((email) => (
            <li key={email}>
              <span className={styles.email}>
                <span className={styles.miniAvatar} aria-hidden>
                  {(email[0] ?? '?').toUpperCase()}
                </span>
                {email}
              </span>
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
          className={styles.addRow}
          style={{ marginBlockStart: 20 }}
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
        >
          <Input
            label="Add a recipient"
            name="recipient"
            type="email"
            value={recipient}
            onChange={setRecipient}
            autoComplete="email"
          />
          <Button type="submit" label="Add recipient" variant="secondary" />
        </form>
      </Card>
      <Card title="Test">
        <ul className={styles.rows}>
          <li>
            <div className={styles.rowText}>
              <strong>Send a test email</strong>
              <p className={styles.muted}>
                Goes to every recipient above, so you can check it lands.
              </p>
            </div>
            <Button
              label="Send test email"
              variant="secondary"
              onClick={async () => {
                const r = await sendTestEmailAction();
                notify(r.message, r.ok ? 'info' : 'error');
              }}
            />
          </li>
        </ul>
      </Card>
    </Stack>
  );
}
