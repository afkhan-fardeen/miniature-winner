'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { can } from '@/lib/auth';
import { allowVerificationCheck, dnsRecordName } from '@/lib/security';
import { getServices } from '@/app/_data';
import { maskToken } from './sites/[siteId]/verify/reasons';
import { track } from '@/app/_data/analytics';
import type {
  ActionResult,
  IssueAction,
  NotificationPrefs,
  PlanTier,
  ScanProgress,
} from '@/app/_data';

export interface FormState {
  error?: string;
  ok?: boolean;
  message?: string;
}

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const okId = (s: unknown): s is string => typeof s === 'string' && ID_RE.test(s);

// ---- wizard -----------------------------------------------------------------------------------

export async function addSiteAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { repo } = await getServices('/sites/new');
  const org = await repo.getOrg();
  if (!can(org.role, 'manage_sites'))
    return { error: "You don't have permission to add sites. Ask an owner or admin." };
  const domain = String(form.get('domain') ?? '').slice(0, 300);
  const r = await repo.addSite(domain);
  if (!r.ok) {
    if (r.error === 'limit') track('plan_limit_reached', { limit: 'sites' });
    return { error: r.message };
  }
  track('site_added', { has_shopify_signals: r.shopifySignals, site_id: r.site.id });
  redirect(`/sites/${r.site.id}/verify`);
}

export interface VerifyDiagnostics {
  host: string;
  /** DNS record name or meta tag name that was looked for. */
  looked: string;
  method: 'dns' | 'meta';
  /** Expected value with everything after the first 6 token characters masked. */
  expected: string;
}

export interface VerifyState {
  status: 'idle' | 'verified' | 'missing' | 'inconclusive' | 'error';
  message: string;
  /** Machine-readable failure reason from the verification service (txt_absent, locked, status_403, ...). */
  reason?: string;
  /** Epoch ms of this check. */
  checkedAt?: number;
  diagnostics?: VerifyDiagnostics;
}

export async function checkVerificationAction(
  siteId: string,
  method: 'dns' | 'meta',
): Promise<VerifyState> {
  if (!okId(siteId) || (method !== 'dns' && method !== 'meta'))
    return { status: 'error', message: 'Invalid request.' };
  const { repo, verification } = await getServices();
  const org = await repo.getOrg();
  if (!can(org.role, 'manage_sites'))
    return { status: 'error', message: "You don't have permission to verify sites." };
  const info = await repo.getVerification(siteId);
  if (!info)
    return { status: 'error', message: 'This site was removed or you no longer have access.' };
  if (!allowVerificationCheck(siteId))
    return { status: 'error', message: 'Too many checks. Try again in a few minutes.' };
  const r = await verification.check({
    host: info.host,
    token: info.token,
    tokenCreatedAt: info.createdAt,
    method,
  });
  const diagnostics: VerifyDiagnostics = {
    host: info.host,
    method,
    looked: method === 'dns' ? dnsRecordName(info.host) : 'meta name="klyroo-site-verification"',
    expected: `${method === 'dns' ? 'klyroo-verify=' : 'content="'}${maskToken(info.token)}${method === 'dns' ? '' : '"'}`,
  };
  const checkedAt = Date.now();
  const reason =
    (r as { reason?: string }).reason ??
    r.detail ??
    (r.outcome === 'missing' ? undefined : 'unknown');
  if (r.outcome === 'verified') {
    const marked = await repo.markVerified(siteId).then(
      () => true,
      () => false,
    );
    if (!marked) {
      return {
        status: 'error',
        message: 'We found the proof but could not save the result. Press Check now again.',
        checkedAt,
        diagnostics,
      };
    }
    track('domain_verified', { method, site_id: siteId });
    // Start monitoring right away. Idempotent: safe if the onboarding watchlist step starts it again.
    const { scans } = await getServices();
    await scans.startFirstScan(siteId).catch(() => undefined);
    revalidatePath('/', 'layout');
    return { status: 'verified', message: 'Ownership confirmed.', checkedAt, diagnostics };
  }
  if (r.outcome === 'missing') {
    return {
      status: 'missing',
      message:
        method === 'dns'
          ? "We can't see the record yet. DNS changes can take a few minutes."
          : "We can't see the tag on your homepage yet. Check it is inside the head of your theme.",
      ...(reason ? { reason } : {}),
      checkedAt,
      diagnostics,
    };
  }
  return {
    status: 'inconclusive',
    message: "We couldn't complete the check.",
    ...(reason ? { reason } : {}),
    checkedAt,
    diagnostics,
  };
}

export async function saveWatchlistAction(siteId: string, form: FormData): Promise<void> {
  if (!okId(siteId)) redirect('/sites');
  const { repo, scans } = await getServices();
  const ids = form.getAll('resource').map(String).filter(okId);
  const skip = form.get('skip') === '1';
  if (!skip) {
    await repo.saveWatchlist(siteId, ids);
  }
  track('watchlist_saved', { count: skip ? 0 : ids.length, skipped: skip, site_id: siteId });
  const s = await scans.startFirstScan(siteId);
  if (s.started) track('first_scan_started', { site_id: siteId });
  redirect(`/sites/${siteId}/scan`);
}

export async function scanProgressAction(siteId: string): Promise<ScanProgress | null> {
  if (!okId(siteId)) return null;
  const { scans, repo } = await getServices();
  if (!(await repo.getSite(siteId))) return null;
  return scans.getProgress(siteId);
}

export async function runScanNowAction(siteId: string): Promise<{ message: string; ok: boolean }> {
  if (!okId(siteId)) return { ok: false, message: 'Invalid request.' };
  const { scans, repo } = await getServices();
  if (!(await repo.getSite(siteId)))
    return { ok: false, message: 'This site was removed or you no longer have access.' };
  const r = await scans.runScanNow(siteId);
  if (r.started) return { ok: true, message: 'Scan queued. Results appear here as checks finish.' };
  if (r.reason === 'cooldown')
    return { ok: false, message: 'A scan ran recently. You can run another in about 10 minutes.' };
  return { ok: false, message: "We couldn't start a scan right now." };
}

// ---- issues -----------------------------------------------------------------------------------

export async function issueActionsAction(
  siteId: string,
  ids: string[],
  action: IssueAction,
  via: 'row' | 'detail' | 'bulk',
): Promise<ActionResult> {
  if (!okId(siteId) || ids.length === 0 || ids.length > 200 || !ids.every(okId))
    return { updated: 0, failed: ids.length };
  const { repo } = await getServices();
  const org = await repo.getOrg();
  if (!can(org.role, 'triage_issues')) return { updated: 0, failed: ids.length };
  const r = await repo.applyIssueAction(siteId, ids, action);
  track('issue_status_changed', { to: action.type, via, site_id: siteId });
  if (action.type === 'ignore')
    track('issue_ignored', { duration: action.duration, scope: action.scope });
  if (action.type === 'expected') track('expected_marked');
  revalidatePath(`/sites/${siteId}`, 'layout');
  return r;
}

export async function recheckAction(
  siteId: string,
  resourceId: string,
): Promise<{ ok: boolean; message: string }> {
  if (!okId(siteId) || !okId(resourceId)) return { ok: false, message: 'Invalid request.' };
  track('recheck_requested');
  return { ok: true, message: 'Re-check queued. The result appears on this page shortly.' };
}

export async function setWatchlistAction(
  siteId: string,
  resourceId: string,
  on: boolean,
  via: string,
): Promise<{ ok: boolean; message: string }> {
  if (!okId(siteId) || !okId(resourceId)) return { ok: false, message: 'Invalid request.' };
  const { repo } = await getServices();
  const org = await repo.getOrg();
  if (!can(org.role, 'edit_watchlist'))
    return { ok: false, message: "You don't have permission to change the watchlist." };
  const r = await repo.setWatchlisted(siteId, resourceId, on);
  if (!r.ok) {
    if (r.reason === 'limit') track('plan_limit_reached', { limit: 'urls' });
    return {
      ok: false,
      message:
        r.reason === 'limit'
          ? "You've reached your URL limit. Upgrade for more."
          : "We couldn't update the watchlist.",
    };
  }
  if (on) track('watchlist_pinned', { via });
  revalidatePath(`/sites/${siteId}`, 'layout');
  return {
    ok: true,
    message: on
      ? 'Pinned to the watchlist. Future failures will be Critical.'
      : 'Removed from the watchlist.',
  };
}

// ---- settings ---------------------------------------------------------------------------------

export async function savePrefsAction(
  p: NotificationPrefs,
  changed: string,
): Promise<{ ok: boolean; message?: string }> {
  const { repo } = await getServices();
  const clean: NotificationPrefs = {
    critical: Boolean(p.critical),
    warning: Boolean(p.warning),
    info: Boolean(p.info),
    daily: Boolean(p.daily),
    weekly: Boolean(p.weekly),
    recipients: p.recipients.filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r)).slice(0, 10),
  };
  try {
    await repo.savePrefs(clean);
  } catch {
    return {
      ok: false,
      message: "We couldn't save your settings. Check your connection and try again.",
    };
  }
  track('notification_pref_changed', { level: changed });
  return { ok: true };
}

export async function sendTestEmailAction(): Promise<{ ok: boolean; message: string }> {
  const { testEmail, session } = await getServices();
  const r = await testEmail.sendTest(session.email);
  if (r.ok) return { ok: true, message: `Test email sent to ${session.email}.` };
  return {
    ok: false,
    message:
      r.reason === 'invalid_address'
        ? 'That address is not valid.'
        : "We couldn't send a test right now (rate limit or not configured).",
  };
}

export async function deleteSiteAction(siteId: string, typed: string): Promise<FormState> {
  if (!okId(siteId)) return { error: 'Invalid request.' };
  const { repo } = await getServices();
  const org = await repo.getOrg();
  if (!can(org.role, 'manage_sites'))
    return { error: "You don't have permission to delete sites." };
  const site = await repo.getSite(siteId);
  if (!site) return { error: 'This site was removed or you no longer have access.' };
  if (typed.trim().toLowerCase() !== site.domain)
    return { error: 'Type the domain exactly to confirm.' };
  try {
    await repo.deleteSite(siteId);
  } catch {
    return { error: "We couldn't delete this site. Try again." };
  }
  redirect('/sites');
}

// ---- billing ----------------------------------------------------------------------------------

/** Redirects to Polar Checkout. Access is granted only by the verified webhook, never by this redirect. */
export async function startCheckoutAction(plan: PlanTier): Promise<FormState> {
  if (!['starter', 'growth', 'scale'].includes(plan)) return { error: 'Unknown plan.' };
  const { checkout, repo } = await getServices();
  const org = await repo.getOrg();
  if (!can(org.role, 'manage_billing'))
    return { error: 'Only the organisation owner can change the plan.' };
  track('checkout_started', { plan });
  const url = await checkout.checkoutUrl(plan, org.id);
  if (!url)
    return {
      error: 'Checkout is not available yet. Contact support and we will switch your plan.',
    };
  redirect(url);
}

export async function openPortalAction(): Promise<FormState> {
  const { checkout, repo } = await getServices();
  const org = await repo.getOrg();
  if (!can(org.role, 'manage_billing'))
    return { error: 'Only the organisation owner can manage billing.' };
  const url = await checkout.portalUrl(org.id);
  if (!url) return { error: "We couldn't open the billing portal. Try again or contact support." };
  redirect(url);
}
