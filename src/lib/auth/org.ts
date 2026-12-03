import { createUserClient, userDb } from '@/lib/db';
import type { Role } from './roles';

export interface OrgContext {
  orgId: string;
  orgName: string;
  role: Role;
}

/**
 * Org bootstrap (AUTH-01): a signed-in user with no membership gets an organisation created through the
 * `create_org` RPC, which makes them owner in one transaction. Idempotent: existing members are returned as is.
 */
export async function ensureOrg(accessToken: string, email: string): Promise<OrgContext> {
  const db = createUserClient({ accessToken });
  const find = async () => {
    const { data, error } = await db
      .from('org_members')
      .select('org_id, role')
      .order('created_at')
      .limit(1);
    if (error) throw new Error(error.message);
    return data?.[0];
  };
  let row = await find();
  if (!row) {
    const local = email.split('@')[0] || 'My';
    await userDb.createOrg(db, `${local}'s organisation`.slice(0, 80));
    row = await find();
  }
  if (!row) throw new Error('Organisation bootstrap failed');
  const { data: org } = await db.from('orgs').select('name').eq('id', row.org_id).maybeSingle();
  const name = org?.name;
  return { orgId: row.org_id as string, orgName: name ?? 'Organisation', role: row.role as Role };
}
