/**
 * User-scoped repository over supabase-js. RLS decides what each call can see or change; none of these
 * functions accept an org id for authorisation. Errors are thrown as DbError so callers map them to HTTP.
 */
import type { UserClient } from './client';
import type { IssueRow, IssueStatus, ResourceRow, SiteRow, VerificationMethod } from './types';

export class DbError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'DbError';
  }
}

function fail(error: { message: string; code?: string } | null): asserts error is null {
  if (error) throw new DbError(error.message, error.code);
}

/** Bootstrap after signup: creates the org and makes the caller its owner in one transaction (AUTH-01). */
export async function createOrg(db: UserClient, name: string): Promise<string> {
  const { data, error } = await db.rpc('create_org', { p_name: name });
  fail(error);
  return data as string;
}

export async function listSites(db: UserClient): Promise<SiteRow[]> {
  const { data, error } = await db
    .from('sites')
    .select('*')
    .neq('status', 'deleted')
    .order('created_at');
  fail(error);
  return data;
}

export async function addSite(
  db: UserClient,
  orgId: string,
  domain: string,
  displayName?: string,
): Promise<SiteRow> {
  const { data, error } = await db
    .from('sites')
    .insert({ org_id: orgId, domain: domain.toLowerCase(), display_name: displayName })
    .select('*')
    .single();
  fail(error);
  return data;
}

export async function startVerification(
  db: UserClient,
  siteId: string,
  method: VerificationMethod,
) {
  const { data, error } = await db.rpc('create_site_verification', {
    p_site: siteId,
    p_method: method,
  });
  fail(error);
  const row = data?.[0];
  if (!row) throw new DbError('verification was not created');
  return row;
}

export interface IssueFilter {
  status?: IssueStatus[];
  siteId?: string;
  limit?: number;
  offset?: number;
}

export async function listIssues(db: UserClient, f: IssueFilter = {}): Promise<IssueRow[]> {
  let q = db.from('issues').select('*').order('last_detected_at', { ascending: false });
  if (f.status?.length) q = q.in('status', f.status);
  if (f.siteId) q = q.eq('site_id', f.siteId);
  const limit = Math.min(f.limit ?? 50, 200);
  const offset = f.offset ?? 0;
  const { data, error } = await q.range(offset, offset + limit - 1);
  fail(error);
  return data;
}

/** Zero rows back means RLS hid the issue or the transition is not allowed for this user; callers treat it as not found. */
export async function setIssueStatus(
  db: UserClient,
  issueId: string,
  status: IssueStatus,
  ignoredUntil?: string,
): Promise<IssueRow | null> {
  const { data, error } = await db
    .from('issues')
    .update({ status, ignored_until: status === 'ignored' ? (ignoredUntil ?? null) : null })
    .eq('id', issueId)
    .select('*')
    .maybeSingle();
  fail(error);
  return data;
}

export async function setWatchlisted(
  db: UserClient,
  resourceId: string,
  on: boolean,
): Promise<ResourceRow | null> {
  const { data, error } = await db
    .from('resources')
    .update({ is_watchlisted: on })
    .eq('id', resourceId)
    .select('*')
    .maybeSingle();
  fail(error);
  return data;
}

export async function addIssueNote(
  db: UserClient,
  issue: Pick<IssueRow, 'id' | 'org_id'>,
  userId: string,
  text: string,
): Promise<void> {
  const { error } = await db
    .from('issue_events')
    .insert({
      issue_id: issue.id,
      org_id: issue.org_id,
      actor_user_id: userId,
      event: 'note',
      data: { text: text.slice(0, 2000) },
    });
  fail(error);
}
