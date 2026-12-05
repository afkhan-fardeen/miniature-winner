/**
 * Member management port: invitations (create, resend, revoke, preview, accept) and the member list.
 * The Supabase implementation calls the definer functions from migration 11 with the user's JWT, so the database
 * decides who may do what. The invitation email is queued through the engine role into the outbox (Resend path);
 * the plaintext token exists only in this module for the duration of the call.
 */
import { createUserClient, getEnginePool, type UserClient } from '@/lib/db';
import { enqueueAlert } from '@/lib/db/engine';
import type { Queryable } from '@/lib/db/queryable';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Org } from './types';

export type InviteRole = 'viewer' | 'member' | 'admin';
export type InviteError =
  | 'forbidden'
  | 'invalid_email'
  | 'invalid_role'
  | 'already_member'
  | 'too_many'
  | 'too_soon'
  | 'not_pending'
  | 'unknown';

export interface MemberView {
  userId: string;
  email: string;
  role: Org['role'];
  joinedAt: string;
}
export interface InviteView {
  id: string;
  email: string;
  role: InviteRole;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
  resendCount: number;
}
export type InviteResult = { ok: true; invite?: InviteView } | { ok: false; error: InviteError };

export interface MemberService {
  listMembers(): Promise<MemberView[]>;
  listInvites(): Promise<InviteView[]>;
  invite(email: string, role: InviteRole): Promise<InviteResult>;
  resend(inviteId: string): Promise<InviteResult>;
  revoke(inviteId: string): Promise<InviteResult>;
  setRole(userId: string, role: InviteRole | 'owner'): Promise<InviteResult>;
  remove(userId: string): Promise<InviteResult>;
  /** Accept page: what the signed-in user is being invited to, or null when the token is not valid for them. */
  preview(token: string): Promise<{ orgName: string; role: InviteRole; expiresAt: string } | null>;
  accept(token: string): Promise<{ ok: true; orgId: string } | { ok: false }>;
}

const TOKEN = /^[0-9a-f]{64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES: readonly string[] = ['viewer', 'member', 'admin'];

/** Maps a Postgres error from the invite functions to a stable code (messages are internal). */
export function mapInviteError(e: { message?: string; code?: string } | null): InviteError {
  const m = e?.message ?? '';
  if (/not allowed|permission denied/.test(m) || e?.code === '42501') return 'forbidden';
  if (/invalid email/.test(m)) return 'invalid_email';
  if (/role cannot be invited/.test(m)) return 'invalid_role';
  if (/already a member/.test(m)) return 'already_member';
  if (/too many pending/.test(m)) return 'too_many';
  if (/resend limit/.test(m)) return 'too_soon';
  if (/not pending/.test(m)) return 'not_pending';
  return 'unknown';
}

export interface InviteMailInput {
  orgId: string;
  inviteId: string;
  email: string;
  orgName: string;
  inviterName: string;
  token: string;
  expiresAt: string;
  /** Distinguishes the first send from each resend (dedupe key). */
  sequence: number;
}

/** Queues the invitation email. `only_to` keeps the token away from the org's owners and admins. */
export async function queueInviteEmail(db: Queryable, i: InviteMailInput): Promise<boolean> {
  return enqueueAlert(db, {
    orgId: i.orgId,
    channel: 'email',
    kind: 'system',
    dedupeKey: `invite:${i.inviteId}:${i.sequence}`,
    payload: {
      template: 'invite',
      vars: {
        org_name: i.orgName,
        inviter_name: i.inviterName,
        expires: new Date(i.expiresAt).toUTCString(),
        token: i.token,
      },
      to: [i.email],
      only_to: true,
    },
  });
}

type Loose = SupabaseClient;
const loose = (db: UserClient) => db as unknown as Loose;

interface InviteRow {
  id: string;
  email: string;
  role: InviteRole;
  status: InviteView['status'];
  expires_at: string;
  created_at: string;
  resend_count: number;
}
const toInvite = (r: InviteRow): InviteView => ({
  id: r.id,
  email: r.email,
  role: r.role,
  status: r.status,
  expiresAt: r.expires_at,
  createdAt: r.created_at,
  resendCount: r.resend_count,
});

export function createSupabaseMemberService(
  accessToken: string,
  session: { email: string },
  getOrg: () => Promise<Org & { name?: string }>,
  mailDb: () => Queryable = () => getEnginePool(),
): MemberService {
  const db = createUserClient({ accessToken });
  const lo = loose(db);
  const orgName = async (orgId: string) => {
    const { data } = await lo.from('orgs').select('name').eq('id', orgId).maybeSingle();
    return (data as { name?: string } | null)?.name ?? 'your organisation';
  };
  return {
    async listMembers() {
      const org = await getOrg();
      const { data, error } = await lo.rpc('list_org_members', { p_org: org.id });
      if (error) return [];
      return (
        data as { user_id: string; email: string; role: Org['role']; created_at: string }[]
      ).map((r) => ({
        userId: r.user_id,
        email: r.email,
        role: r.role,
        joinedAt: r.created_at,
      }));
    },
    async listInvites() {
      const { data, error } = await lo
        .from('org_invites')
        .select('id,email,role,status,expires_at,created_at,resend_count')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) return [];
      return (data as InviteRow[]).map(toInvite);
    },
    async invite(email, role) {
      const e = email.trim().toLowerCase();
      if (e.length > 254 || !EMAIL.test(e)) return { ok: false, error: 'invalid_email' };
      if (!ROLES.includes(role)) return { ok: false, error: 'invalid_role' };
      const org = await getOrg();
      const { data, error } = await lo.rpc('create_org_invite', {
        p_org: org.id,
        p_email: e,
        p_role: role,
      });
      if (error) return { ok: false, error: mapInviteError(error) };
      const row = (data as { id: string; token: string; expires_at: string }[])[0];
      if (!row) return { ok: false, error: 'unknown' };
      await queueInviteEmail(mailDb(), {
        orgId: org.id,
        inviteId: row.id,
        email: e,
        orgName: await orgName(org.id),
        inviterName: session.email,
        token: row.token,
        expiresAt: row.expires_at,
        sequence: 0,
      });
      return { ok: true };
    },
    async resend(inviteId) {
      const org = await getOrg();
      const { data, error } = await lo.rpc('resend_org_invite', { p_invite: inviteId });
      if (error) return { ok: false, error: mapInviteError(error) };
      const row = (
        data as { id: string; email: string; token: string; expires_at: string }[] | null
      )?.[0];
      if (!row) return { ok: false, error: 'unknown' };
      const { data: meta } = await lo
        .from('org_invites')
        .select('resend_count')
        .eq('id', inviteId)
        .maybeSingle();
      await queueInviteEmail(mailDb(), {
        orgId: org.id,
        inviteId: row.id,
        email: row.email,
        orgName: await orgName(org.id),
        inviterName: session.email,
        token: row.token,
        expiresAt: row.expires_at,
        sequence: (meta as { resend_count?: number } | null)?.resend_count ?? 1,
      });
      return { ok: true };
    },
    async revoke(inviteId) {
      const { data, error } = await lo.rpc('revoke_org_invite', { p_invite: inviteId });
      if (error) return { ok: false, error: mapInviteError(error) };
      return data === true ? { ok: true } : { ok: false, error: 'not_pending' };
    },
    async setRole(userId, role) {
      const org = await getOrg();
      const { data, error } = await lo
        .from('org_members')
        .update({ role })
        .eq('org_id', org.id)
        .eq('user_id', userId)
        .select('user_id');
      if (error) return { ok: false, error: mapInviteError(error) };
      return (data as unknown[]).length ? { ok: true } : { ok: false, error: 'forbidden' };
    },
    async remove(userId) {
      const org = await getOrg();
      const { data, error } = await lo
        .from('org_members')
        .delete()
        .eq('org_id', org.id)
        .eq('user_id', userId)
        .select('user_id');
      if (error) return { ok: false, error: mapInviteError(error) };
      return (data as unknown[]).length ? { ok: true } : { ok: false, error: 'forbidden' };
    },
    async preview(token) {
      if (!TOKEN.test(token)) return null;
      const { data, error } = await lo.rpc('preview_org_invite', { p_token: token });
      const r = (data as { org_name: string; role: InviteRole; expires_at: string }[] | null)?.[0];
      if (error || !r) return null;
      return { orgName: r.org_name, role: r.role, expiresAt: r.expires_at };
    },
    async accept(token) {
      if (!TOKEN.test(token)) return { ok: false };
      const { data, error } = await lo.rpc('accept_org_invite', { p_token: token });
      return error || typeof data !== 'string' ? { ok: false } : { ok: true, orgId: data };
    },
  };
}

const fixtureMemberState: Record<
  string,
  { members: MemberView[]; invites: InviteView[]; n: number }
> = {};

/** In-memory implementation for fixture mode (one owner, invitations kept for the process lifetime). */
export function createFixtureMemberService(email: string): MemberService {
  // Kept per fixture user for the process lifetime: the service is created per request.
  const st = (fixtureMemberState[email] ??= {
    members: [
      { userId: 'fixture-user', email, role: 'owner', joinedAt: new Date(0).toISOString() },
    ],
    invites: [],
    n: 0,
  });
  const { members, invites } = st;
  return {
    async listMembers() {
      return members;
    },
    async listInvites() {
      return invites;
    },
    async invite(e, role) {
      const addr = e.trim().toLowerCase();
      if (!EMAIL.test(addr)) return { ok: false, error: 'invalid_email' };
      if (!ROLES.includes(role)) return { ok: false, error: 'invalid_role' };
      if (members.some((m) => m.email.toLowerCase() === addr))
        return { ok: false, error: 'already_member' };
      const now = new Date();
      invites.unshift({
        id: `fixture-invite-${++st.n}`,
        email: addr,
        role,
        status: 'pending',
        expiresAt: new Date(now.getTime() + 7 * 864e5).toISOString(),
        createdAt: now.toISOString(),
        resendCount: 0,
      });
      return { ok: true };
    },
    async resend(id) {
      const i = invites.find((x) => x.id === id);
      if (!i || i.status !== 'pending') return { ok: false, error: 'not_pending' };
      i.resendCount++;
      return { ok: true };
    },
    async revoke(id) {
      const i = invites.find((x) => x.id === id);
      if (!i || i.status !== 'pending') return { ok: false, error: 'not_pending' };
      i.status = 'revoked';
      return { ok: true };
    },
    async setRole() {
      return { ok: false, error: 'forbidden' };
    },
    async remove() {
      return { ok: false, error: 'forbidden' };
    },
    async preview() {
      return null;
    },
    async accept() {
      return { ok: false };
    },
  };
}
