'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, EmptyState, Input, Pill, Select, Time, useNotify } from '@/ui';
import type { InviteView, MemberView } from '@/app/_data';
import { inviteMemberAction, resendInviteAction, revokeInviteAction } from '../../members-actions';
import styles from '../../panels.module.css';

const ERRORS: Record<string, string> = {
  forbidden: 'Only owners and admins can invite people.',
  invalid_email: 'Enter a valid email address.',
  invalid_role: 'Choose viewer, member or admin.',
  already_member: 'That person is already a member.',
  too_many: 'There are too many pending invitations. Revoke one first.',
  too_soon: 'This invitation was resent recently. Try again later.',
  not_pending: 'This invitation is no longer pending.',
  unknown: "We couldn't send that. Try again.",
};

export function MembersPanel({
  members,
  invites,
  canManage,
}: {
  members: MemberView[];
  invites: InviteView[];
  canManage: boolean;
}) {
  const router = useRouter();
  const notify = useNotify();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = invites.filter((i) => i.status === 'pending');

  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    const r = await fn();
    if (r.ok) {
      notify(done);
      router.refresh();
    } else notify(ERRORS[r.error ?? 'unknown'] ?? ERRORS.unknown!, 'error');
  };

  return (
    <>
      <Card title="Members">
        <ul className={styles.rows} aria-label="Members">
          {members.map((m) => (
            <li key={m.userId}>
              <div className={styles.rowText}>
                <strong style={{ overflowWrap: 'anywhere' }}>{m.email}</strong>
              </div>
              <Pill tone="info">{m.role}</Pill>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Invite a teammate">
        {canManage ? (
          <form
            noValidate
            style={{ display: 'grid', gap: 14, maxInlineSize: 520 }}
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError('');
              const fd = new FormData();
              fd.set('email', email);
              fd.set('role', role);
              const r = await inviteMemberAction(fd);
              setBusy(false);
              if (r.ok) {
                setEmail('');
                notify(`Invitation sent to ${email.trim()}`);
                router.refresh();
              } else setError(ERRORS[r.error ?? 'unknown'] ?? ERRORS.unknown!);
            }}
          >
            <Input
              label="Email address"
              name="email"
              type="email"
              value={email}
              onChange={setEmail}
              error={error || undefined}
              autoComplete="off"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="send"
              required
            />
            <Select
              label="Role"
              name="role"
              value={role}
              onChange={setRole}
              options={[
                { value: 'viewer', label: 'Viewer: read only' },
                { value: 'member', label: 'Member: triage issues, edit watchlists' },
                { value: 'admin', label: 'Admin: also sites, members and billing' },
              ]}
            />
            <div>
              <Button type="submit" label="Send invitation" isLoading={busy} />
            </div>
          </form>
        ) : (
          <p className={styles.muted}>Ask an owner or admin to invite people.</p>
        )}
      </Card>
      <Card title="Pending invitations">
        {pending.length === 0 ? (
          <EmptyState title="No pending invitations" illustration="empty">
            Invitations stay valid for 7 days. People you invite accept from the emailed link.
          </EmptyState>
        ) : (
          <ul className={styles.rows} aria-label="Pending invitations">
            {pending.map((i) => (
              <li key={i.id}>
                <div className={styles.rowText}>
                  <strong style={{ overflowWrap: 'anywhere' }}>{i.email}</strong>
                  <p className={styles.muted}>
                    {i.role}, expires <Time iso={i.expiresAt} />
                  </p>
                </div>
                {canManage ? (
                  <span style={{ display: 'flex', gap: 8 }}>
                    <Button
                      label="Resend"
                      variant="secondary"
                      size="sm"
                      onClick={() => act(() => resendInviteAction(i.id), 'Invitation resent')}
                    />
                    <Button
                      label="Revoke"
                      variant="ghost"
                      size="sm"
                      onClick={() => act(() => revokeInviteAction(i.id), 'Invitation revoked')}
                    />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
