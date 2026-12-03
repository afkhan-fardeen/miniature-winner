/** Role matrix from 05-security.md. UI uses it to hide controls; RLS and server actions enforce it. */
export type Role = 'viewer' | 'member' | 'admin' | 'owner';
export type Capability =
  | 'view'
  | 'triage_issues'
  | 'edit_watchlist'
  | 'manage_sites'
  | 'manage_members'
  | 'manage_billing'
  | 'delete_org';

const MIN: Record<Capability, Role> = {
  view: 'viewer',
  triage_issues: 'member',
  edit_watchlist: 'member',
  manage_sites: 'admin',
  manage_members: 'admin',
  manage_billing: 'owner',
  delete_org: 'owner',
};
const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export function can(role: Role, capability: Capability): boolean {
  return RANK[role] >= RANK[MIN[capability]];
}
