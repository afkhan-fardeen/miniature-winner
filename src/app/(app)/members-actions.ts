'use server';

import { revalidatePath } from 'next/cache';
import { getServices, type InviteError, type InviteRole } from '@/app/_data';
import { can } from '@/lib/auth';

export interface MemberActionState {
  ok: boolean;
  error?: InviteError;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const okId = (id: string) => UUID.test(id) || id.startsWith('fixture-');

async function gate(): Promise<
  { ok: true; members: Awaited<ReturnType<typeof getServices>>['members'] } | { ok: false }
> {
  const { repo, members } = await getServices();
  const org = await repo.getOrg();
  return can(org.role, 'manage_members') ? { ok: true, members } : { ok: false };
}

const done = (r: { ok: boolean; error?: InviteError }): MemberActionState => {
  revalidatePath('/settings/organisation');
  return r.ok ? { ok: true } : { ok: false, error: r.error ?? 'unknown' };
};

/** Invite by email. The database re-checks the role (admin or owner) and refuses owner invitations. */
export async function inviteMemberAction(form: FormData): Promise<MemberActionState> {
  const g = await gate();
  if (!g.ok) return { ok: false, error: 'forbidden' };
  const role = String(form.get('role') ?? 'member') as InviteRole;
  return done(await g.members.invite(String(form.get('email') ?? ''), role));
}

export async function resendInviteAction(inviteId: string): Promise<MemberActionState> {
  const g = await gate();
  if (!g.ok || !okId(inviteId)) return { ok: false, error: 'forbidden' };
  return done(await g.members.resend(inviteId));
}

export async function revokeInviteAction(inviteId: string): Promise<MemberActionState> {
  const g = await gate();
  if (!g.ok || !okId(inviteId)) return { ok: false, error: 'forbidden' };
  return done(await g.members.revoke(inviteId));
}

/** Accept page action: the token comes from the emailed link and must belong to the signed-in account. */
export async function acceptInviteAction(token: string): Promise<{ ok: boolean }> {
  const { members } = await getServices(`/invite?token=${encodeURIComponent(token)}`);
  const r = await members.accept(token);
  if (r.ok) revalidatePath('/', 'layout');
  return { ok: r.ok };
}
