/**
 * Job processing: fetch, detect, confirm, persist. One job = one check execution (02-architecture.md steps 5-11).
 * Everything after the fetch runs in ONE transaction that first completes the job, so a duplicate delivery
 * (expired lease, REL-01) loses the race on complete_job and rolls back without writing anything.
 */
import { engineDb } from '@/lib/db';
import type { Queryable } from '@/lib/db/queryable';
import type { CheckKind, JobRow, Json } from '@/lib/db/types';
import { safeFetch } from '@/lib/fetcher';
import type { FetchOptions, FetchResult } from '@/lib/fetcher/types';
import { isSiteLevelSymptom, siteDownTripped, siteHealthCounts } from './breaker';
import { afterFailedAttempt, confirmationPlan } from './confirm';
import { SEVERITY_RANK, severityFor } from './severity';
import {
  classifyImage,
  classifyRedirect,
  classifyUrl,
  imageFindings,
  InfraError,
  needsRangeFallback,
  type ImageProbe,
} from './detect';
import { IMAGE_CACHE_TTL_MS, type EngineDeps } from './deps';
import { fingerprint } from './fingerprint';
import { countPasses, raiseIssue, type IssueScope } from './issues';
import {
  diffSeo,
  extractSeo,
  seoHash,
  toSnapshot,
  volatileFields,
  type SeoField,
  type SeoFields,
} from './seo';
import { runDiscovery, runSitemap } from './sitemap-job';
import {
  confirmKey,
  activeIssuesFor,
  dayStartPassed,
  insertRedirectSnapshot,
  insertSeoSnapshot,
  lastResult,
  latestRedirectSnapshot,
  latestSeoSnapshots,
  loadAssets,
  loadCheck,
  parseConfirmAttempt,
  setCheckRun,
  type CheckContext,
} from './store';
import type { CheckRun, Finding, SeverityOverrides } from './types';

export type JobOutcome =
  | { status: 'done'; kind: string; run?: CheckRun['kind']; issues: number; resolved: number }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string; final: 'queued' | 'dead' | null };

interface Executed {
  run: CheckRun;
  seo?: { fields: SeoFields; hash: string };
  redirect?: { destination: string | null; hops: number; chain: Json; isNew: boolean };
}

export function siteHosts(ctx: Pick<CheckContext, 'domain' | 'settings'>): string[] {
  const out = new Set<string>([ctx.domain]);
  out.add(ctx.domain.startsWith('www.') ? ctx.domain.slice(4) : `www.${ctx.domain}`);
  const s = ctx.settings as { aliases?: unknown; myshopify_domain?: unknown } | null;
  if (Array.isArray(s?.aliases))
    for (const a of s.aliases.slice(0, 6)) if (typeof a === 'string') out.add(a.toLowerCase());
  if (typeof s?.myshopify_domain === 'string') out.add(s.myshopify_domain.toLowerCase());
  return [...out];
}

export function siteSettings(ctx: Pick<CheckContext, 'settings'>) {
  const s = (ctx.settings ?? {}) as {
    nav_paths?: unknown;
    severity_overrides?: SeverityOverrides;
    seo_ignored_fields?: unknown;
    ignore_locale_redirects?: unknown;
  };
  return {
    navPaths: Array.isArray(s.nav_paths) ? (s.nav_paths as string[]) : [],
    overrides: (s.severity_overrides && typeof s.severity_overrides === 'object'
      ? s.severity_overrides
      : {}) as SeverityOverrides,
    ignoredFields: (Array.isArray(s.seo_ignored_fields) ? s.seo_ignored_fields : []) as SeoField[],
    ignoreLocale: s.ignore_locale_redirects !== false,
  };
}

export async function polite(
  deps: EngineDeps,
  host: string,
  spacingMs = deps.cfg.REQUEST_SPACING_MS,
): Promise<void> {
  const at = await engineDb.reserveThrottleSlot(deps.db, host, spacingMs);
  const wait = at.getTime() - Date.now();
  if (wait > 0) await deps.sleep(Math.min(wait, 60_000));
}

export async function doFetch(
  deps: EngineDeps,
  ctx: Pick<CheckContext, 'domain' | 'settings'>,
  url: string,
  opts: FetchOptions,
  images = false,
): Promise<{ res: FetchResult; ms: number }> {
  const started = Date.now();
  const f = deps.fetch ?? safeFetch;
  const res = await f(
    url,
    { verifiedHosts: siteHosts(ctx), allowImageHosts: images, ...deps.fetchCtx },
    opts,
  );
  return { res, ms: Date.now() - started };
}

const pageOpts = (deps: EngineDeps): FetchOptions => ({
  onOverflow: 'truncate',
  maxBodyBytes: deps.cfg.PAGE_BODY_CAP_BYTES,
  connectTimeoutMs: 5000,
  headersTimeoutMs: 10_000,
  totalTimeoutMs: deps.cfg.TIMEOUT_PAGE_S * 1000,
});

async function execUrl(deps: EngineDeps, ctx: CheckContext): Promise<Executed> {
  await polite(deps, ctx.domain);
  const { res, ms } = await doFetch(deps, ctx, `https://${ctx.domain}${ctx.path}`, pageOpts(deps));
  return { run: classifyUrl(res, ctx.path!, ms) };
}

async function execSeo(deps: EngineDeps, ctx: CheckContext): Promise<Executed> {
  await polite(deps, ctx.domain);
  const { res, ms } = await doFetch(deps, ctx, `https://${ctx.domain}${ctx.path}`, pageOpts(deps));
  const run = classifyUrl(res, ctx.path!, ms);
  if (run.kind === 'blocked' || run.kind === 'locked' || run.kind === 'inconclusive')
    return { run };
  // Failures belong to the URL check; the snapshot is only updated from a healthy 2xx page.
  if (!res.ok || res.status < 200 || res.status >= 300)
    return { run: { ...run, kind: 'pass', findings: [] } };
  const fields = extractSeo(res.body, res.headers, res.url);
  return { run: { ...run, kind: 'pass', findings: [] }, seo: { fields, hash: seoHash(fields) } };
}

async function execImg(deps: EngineDeps, ctx: CheckContext): Promise<Executed> {
  if (ctx.rkind !== 'product') return { run: { kind: 'pass', findings: [] } };
  const assets = await loadAssets(deps.db, ctx.resource_id!);
  const images = assets.map((a) => ({ src: a.src, position: a.position }));
  const probes = new Map<string, ImageProbe>();
  for (const img of images.slice(0, deps.cfg.IMAGES_PER_PRODUCT)) {
    const hit = deps.imageCache.get(img.src);
    if (hit && Date.now() - hit.at < IMAGE_CACHE_TTL_MS) {
      probes.set(img.src, hit.probe);
      continue;
    }
    let host = ctx.domain;
    try {
      host = new URL(img.src).hostname;
    } catch {
      // invalid stored URL: let the fetcher reject it
    }
    await polite(deps, host, host === ctx.domain ? deps.cfg.REQUEST_SPACING_MS : 50);
    const o: FetchOptions = {
      method: 'HEAD',
      totalTimeoutMs: deps.cfg.TIMEOUT_IMAGE_S * 1000,
      onOverflow: 'truncate',
      maxBodyBytes: 2048,
    };
    let { res } = await doFetch(deps, ctx, img.src, o, true);
    if (needsRangeFallback(res)) {
      await polite(deps, host, host === ctx.domain ? deps.cfg.REQUEST_SPACING_MS : 50);
      ({ res } = await doFetch(
        deps,
        ctx,
        img.src,
        { ...o, method: 'GET', headers: { Range: 'bytes=0-1023' } },
        true,
      ));
    }
    const probe = classifyImage(res);
    probes.set(img.src, probe);
    if (probe.ok && !probe.blocked) deps.imageCache.set(img.src, { probe, at: Date.now() });
  }
  return {
    run: imageFindings(ctx.path!, images, probes, { listKnown: ctx.source === 'products_json' }),
  };
}

async function execRdr(deps: EngineDeps, ctx: CheckContext): Promise<Executed> {
  const snap = await latestRedirectSnapshot(deps.db, ctx.resource_id!);
  const st = siteSettings(ctx);
  await polite(deps, ctx.domain);
  const { res, ms } = await doFetch(deps, ctx, `https://${ctx.domain}${ctx.path}`, pageOpts(deps));
  const run = classifyRedirect(
    res,
    {
      path: ctx.path!,
      siteHosts: siteHosts(ctx),
      baseline: snap ? snap.destination_path : undefined,
      ignoreLocale: st.ignoreLocale,
      chainWarnHops: deps.cfg.RDR_CHAIN_WARN_HOPS,
    },
    ms,
  );
  const o = run.observed as { destination: string | null; hops: number } | null;
  return {
    run,
    ...(o && (run.kind === 'pass' || run.kind === 'fail')
      ? {
          redirect: {
            destination: o.destination,
            hops: o.hops,
            chain: run.chain ?? null,
            isNew: !snap,
          },
        }
      : {}),
  };
}

function facts(ctx: CheckContext) {
  const st = siteSettings(ctx);
  const path = ctx.path ?? '*';
  return {
    st,
    important: Boolean(ctx.watchlisted) || path === '/' || st.navPaths.includes(path),
  };
}

function scopeOf(ctx: CheckContext): IssueScope {
  const { st, important } = facts(ctx);
  return {
    orgId: ctx.org_id,
    siteId: ctx.site_id,
    resourceId: ctx.resource_id,
    domain: ctx.domain,
    path: ctx.path,
    important,
    check: ctx.kind,
    overrides: st.overrides,
  };
}

/** Everything that happens after the fetch. Runs inside the job's transaction. */
async function settle(
  deps: EngineDeps,
  tx: Queryable,
  job: JobRow,
  ctx: CheckContext,
  ex: Executed,
  canaryOk: boolean,
): Promise<{ issues: number; resolved: number }> {
  const now = deps.now();
  const run = ex.run;
  const scope = scopeOf(ctx);
  const prevAttempt = parseConfirmAttempt(job.dedupe_key);
  const attemptNo = prevAttempt === null ? 1 : prevAttempt + 1;
  const last = await lastResult(tx, ctx.check_id);
  const pendingSuspect =
    ctx.last_outcome === 'suspect' && last?.outcome === 'suspect' ? last : null;
  const base = {
    orgId: ctx.org_id,
    siteId: ctx.site_id,
    checkId: ctx.check_id,
    resourceId: ctx.resource_id,
    jobId: job.id,
    attempt: job.attempts,
    httpStatus: run.httpStatus ?? null,
    responseMs: run.responseMs ?? null,
    finalUrl: run.finalUrl ?? null,
    redirectChain: run.chain ?? null,
  };
  let issues = 0;
  let resolved = 0;
  const enqueueNext = async (attempt: number, delayS: number) =>
    engineDb.enqueueConfirmation(tx, ctx.check_id, confirmKey(attempt, now), delayS);
  const stats = (failures: number) =>
    engineDb.bumpDailyStats(tx, {
      siteId: ctx.site_id,
      orgId: ctx.org_id,
      kind: ctx.kind,
      runs: 1,
      failures,
      p95Ms: run.responseMs ?? null,
    });

  // blocked, locked, inconclusive: never a content issue, never a failure (04-engine.md rule)
  if (run.kind === 'blocked' || run.kind === 'locked' || run.kind === 'inconclusive') {
    await engineDb.insertCheckResult(tx, {
      ...base,
      outcome: 'error',
      errorCode: run.kind,
      observed: { run: run.kind },
    });
    await setCheckRun(tx, ctx.check_id);
    if (run.kind === 'blocked')
      await engineDb.penalizeHost(tx, ctx.domain, Math.ceil((run.retryAfterMs ?? 60_000) / 1000));
    if (run.kind === 'locked') {
      await raiseIssue(
        tx,
        { ...scope, resourceId: null, path: null, important: true, check: ctx.kind },
        { code: 'SITE.LOCKED', subject: '*', transient: false },
        now,
      );
      issues++;
    }
    await stats(0);
    return { issues, resolved };
  }

  if (run.kind === 'pass') await engineDb.recordHealthy(tx, ctx.domain);

  const present = new Set(run.findings.map(fingerprint));

  // ---- SEO: hash comparison with a grace window instead of the transient/deterministic ladder
  if (ctx.kind === 'seo' && ex.seo) {
    const r = await settleSeo(
      deps,
      tx,
      job,
      ctx,
      ex.seo,
      scope,
      pendingSuspect,
      attemptNo,
      base,
      enqueueNext,
    );
    await stats(0);
    return r;
  }

  if (ctx.kind === 'rdr' && ex.redirect?.isNew && run.kind === 'pass') {
    await insertRedirectSnapshot(
      tx,
      { orgId: scope.orgId, siteId: scope.siteId, resourceId: ctx.resource_id! },
      ctx.path!,
      ex.redirect.destination,
      ex.redirect.hops,
      ex.redirect.chain,
    );
  }

  if (run.kind === 'pass') {
    const first = ctx.last_outcome !== 'ok' || (await dayStartPassed(tx, ctx.last_run_at));
    if (first || pendingSuspect) {
      await engineDb.insertCheckResult(tx, {
        ...base,
        outcome: 'ok',
        observed: pendingSuspect
          ? { recovered_after_suspect: true, flap: true }
          : (run.observed ?? null),
      });
    }
    await engineDb.updateCheckSummary(tx, ctx.check_id, {
      outcome: 'ok',
      httpStatus: run.httpStatus,
    });
    if (ctx.kind !== 'seo') resolved += await countPasses(tx, scope, present, now);
    // a page answering again counts toward recovery of a site-level issue (SITE.UNREACHABLE)
    if (ctx.kind === 'url' && ctx.resource_id)
      resolved += await countPasses(tx, { ...scope, resourceId: null, path: null }, new Set(), now);
    await stats(0);
    return { issues, resolved };
  }

  // ---- fail
  const fps = run.findings.map((f) => ({ f, fp: fingerprint(f) }));
  // a failing observation breaks the pass streak of the issues it matches, even before it is confirmed (ISS-06)
  if (fps.length) {
    await tx.query(
      `update public.issues set consecutive_passes = 0 where site_id = $1::uuid and fingerprint = any($2::text[]) and status in ('open', 'acknowledged') and consecutive_passes > 0`,
      [ctx.site_id, fps.map((x) => x.fp)],
    );
  }
  const prevFps = new Map<string, { code: string; transient: boolean }>(
    pendingSuspect && Array.isArray((pendingSuspect.observed as { findings?: unknown })?.findings)
      ? ((
          pendingSuspect.observed as {
            findings: { fp: string; code: string; transient: boolean }[];
          }
        ).findings.map((x) => [x.fp, x] as const) as [
          string,
          { code: string; transient: boolean },
        ][])
      : [],
  );
  const isConfirm = prevAttempt !== null && pendingSuspect !== null;
  const considered = isConfirm ? fps.filter((x) => prevFps.has(x.fp)) : fps;
  const agrees = considered.length > 0;
  const sev = (f: Finding) => severityFor(f, scope.important, scope.overrides);
  const top = considered.reduce<Finding | null>(
    (m, x) => (m === null || SEVERITY_RANK[sev(x.f)] > SEVERITY_RANK[sev(m)] ? x.f : m),
    null,
  );
  const plan = confirmationPlan(
    top ? sev(top) : 'warning',
    considered.some((x) => x.f.transient),
    deps.cfg,
    deps.rand,
  );
  const n = isConfirm ? attemptNo : 1;
  const decision = afterFailedAttempt(plan, n, agrees);
  const observed = (extra: Json = {}): Json => ({
    attempt: n,
    findings: considered.map((x) => ({ fp: x.fp, code: x.f.code, transient: x.f.transient })),
    ...(typeof extra === 'object' && extra && !Array.isArray(extra) ? extra : {}),
  });

  if (decision.action === 'confirm') {
    if (!canaryOk) {
      // our network may be the problem: confirm nothing, try again later
      await engineDb.insertCheckResult(tx, {
        ...base,
        outcome: 'error',
        errorCode: 'canary_failed',
        observed: observed({ canary: false }),
      });
      await setCheckRun(tx, ctx.check_id);
      await stats(0);
      return { issues, resolved };
    }
    await engineDb.insertCheckResult(tx, { ...base, outcome: 'fail', observed: observed() });
    await engineDb.updateCheckSummary(tx, ctx.check_id, {
      outcome: 'fail',
      httpStatus: run.httpStatus,
    });
    // URL-08: most URL checks failing with site-level symptoms means the storefront is down, not N pages.
    const collapsible = ctx.kind === 'url' ? considered.filter((x) => isSiteLevelSymptom(x.f)) : [];
    let siteDown = false;
    if (collapsible.length) {
      const counts = await siteHealthCounts(
        tx,
        ctx.site_id,
        ctx.check_id,
        now,
        deps.cfg.BURST_WINDOW_MIN,
      );
      siteDown = siteDownTripped(counts, deps.cfg);
      if (siteDown) {
        await raiseIssue(
          tx,
          { ...scope, resourceId: null, path: null, important: true },
          {
            code: 'SITE.UNREACHABLE',
            subject: '*',
            transient: true,
            detail: { failing_urls: counts.failing, monitored_urls: counts.total },
          },
          now,
        );
        issues++;
      }
    }
    for (const x of considered) {
      if (siteDown && isSiteLevelSymptom(x.f)) continue;
      await raiseIssue(tx, scope, x.f, now);
      issues++;
    }
  } else if (decision.action === 'recheck') {
    await engineDb.insertCheckResult(tx, { ...base, outcome: 'suspect', observed: observed() });
    await engineDb.updateCheckSummary(tx, ctx.check_id, {
      outcome: 'suspect',
      httpStatus: run.httpStatus,
    });
    await enqueueNext(decision.nextAttempt - 1, decision.delayS);
  } else {
    // disagreed: guards against flapping and stale CDN variants; no change recorded
    await engineDb.insertCheckResult(tx, {
      ...base,
      outcome: 'ok',
      observed: { flap: true, disagreed: true, findings: observed() },
    });
    await engineDb.updateCheckSummary(tx, ctx.check_id, {
      outcome: 'ok',
      httpStatus: run.httpStatus,
    });
  }
  resolved += await countPasses(tx, scope, present, now);
  await stats(1);
  return { issues, resolved };
}

async function settleSeo(
  deps: EngineDeps,
  tx: Queryable,
  job: JobRow,
  ctx: CheckContext,
  seo: { fields: SeoFields; hash: string },
  scope: IssueScope,
  pending: { observed: Json | null } | null,
  attemptNo: number,
  base: Omit<Parameters<typeof engineDb.insertCheckResult>[1], 'outcome'>,
  enqueueNext: (attempt: number, delayS: number) => Promise<string | null>,
): Promise<{ issues: number; resolved: number }> {
  const now = deps.now();
  const rid = ctx.resource_id!;
  const hist = await latestSeoSnapshots(tx, rid, deps.cfg.VOLATILE_WINDOW);
  const prev = hist[0];
  const snapNow = toSnapshot(seo.fields);
  const ids = { orgId: ctx.org_id, siteId: ctx.site_id, resourceId: rid };
  const ok = (observed: Json | null = null) =>
    engineDb.insertCheckResult(tx, { ...base, outcome: 'ok', observed });
  let resolved = 0;
  const done = () =>
    engineDb.updateCheckSummary(tx, ctx.check_id, { outcome: 'ok', httpStatus: base.httpStatus });

  if (!prev) {
    // first scan: store the baseline; nothing to compare
    await insertSeoSnapshot(tx, ids, snapNow, seo.hash);
    await ok({ baseline: true });
    await done();
    return { issues: 0, resolved };
  }
  if (prev.content_hash === seo.hash) {
    const weekOld = now.getTime() - prev.captured_at.getTime() > 7 * 86_400_000;
    if (weekOld) await insertSeoSnapshot(tx, ids, snapNow, seo.hash); // heartbeat snapshot
    if (pending) await ok({ recovered_after_suspect: true, flap: true });
    else if (ctx.last_outcome !== 'ok' || (await dayStartPassed(tx, ctx.last_run_at))) await ok();
    await done();
    resolved += await countPasses(
      tx,
      scope,
      new Set(),
      now,
      await clearedSeo(tx, scope, snapNow, ctx),
    );
    return { issues: 0, resolved };
  }

  const cand = (pending?.observed as { seoCandidate?: string; round?: number } | null) ?? null;
  const isConfirm =
    parseConfirmAttempt(job.dedupe_key) !== null && cand?.seoCandidate !== undefined;
  const round = (cand?.round ?? 0) + 1;
  if (!isConfirm || cand?.seoCandidate !== seo.hash) {
    // first sighting, or the value moved again inside the grace window: wait for a stable value (SEO-09)
    if (round > 3) {
      await ok({ flap: true, gave_up: true });
      await done();
      return { issues: 0, resolved };
    }
    await engineDb.insertCheckResult(tx, {
      ...base,
      outcome: 'suspect',
      observed: { seoCandidate: seo.hash, round },
    });
    await engineDb.updateCheckSummary(tx, ctx.check_id, {
      outcome: 'suspect',
      httpStatus: base.httpStatus,
    });
    await enqueueNext(round, deps.cfg.SEO_GRACE_MIN * 60);
    return { issues: 0, resolved };
  }

  // Both fetches agree on the new value: accept it as the baseline and report each changed field.
  await insertSeoSnapshot(tx, ids, snapNow, seo.hash);
  const settings = siteSettings(ctx);
  const cleared = await clearedSeo(tx, scope, snapNow, ctx);
  // SEO subjects are per resource: the fingerprint key is (site, code|path#field), never the bare field
  const findings = diffSeo(prev, seo.fields, {
    siteHosts: siteHosts(ctx),
    ignoredFields: settings.ignoredFields,
    volatileFields: volatileFields(hist, deps.cfg.VOLATILE_WINDOW, deps.cfg.VOLATILE_CHANGES),
  })
    .map((f) => ({ ...f, subject: `${ctx.path}#${f.subject}` }))
    .filter((f) => !cleared.has(fingerprint(f)));
  await engineDb.insertCheckResult(tx, {
    ...base,
    outcome: findings.length ? 'fail' : 'ok',
    observed: { changed: findings.map((f) => f.code), before: prev.content_hash, after: seo.hash },
  });
  await done();
  for (const f of findings) await raiseIssue(tx, scope, f, now);
  resolved += await countPasses(tx, scope, new Set(findings.map(fingerprint)), now, cleared);
  return { issues: findings.length, resolved };
}

/** SEO issues resolve only when their condition clears (noindex gone, canonical back on-domain); other changes wait for the merchant. */
async function clearedSeo(
  tx: Queryable,
  scope: IssueScope,
  snap: { robots: string[]; canonical: string | null },
  ctx: CheckContext,
): Promise<Set<string>> {
  const active = await activeIssuesFor(tx, scope.siteId, scope.resourceId, 'seo');
  const hosts = new Set(siteHosts(ctx).map((h) => h.replace(/^www\./, '')));
  const out = new Set<string>();
  for (const i of active) {
    if (
      i.evidence.code === 'SEO.ROBOTS' &&
      i.evidence.flags?.noindex &&
      !snap.robots.includes('noindex')
    )
      out.add(i.fingerprint);
    if (i.evidence.code === 'SEO.CANONICAL' && i.evidence.flags?.offDomain) {
      let on = snap.canonical === null;
      try {
        if (snap.canonical) on = hosts.has(new URL(snap.canonical).hostname.replace(/^www\./, ''));
      } catch {
        on = false;
      }
      if (on) out.add(i.fingerprint);
    }
  }
  return out;
}

/** Run one claimed job end to end. Never throws: failures become failJob() with backoff or dead-letter. */
export async function processJob(
  deps: EngineDeps,
  job: JobRow,
  worker: string,
): Promise<JobOutcome> {
  try {
    if (job.kind === 'discovery') return await runDiscovery(deps, job, worker);
    const ctx = job.check_id ? await loadCheck(deps.db, job.check_id) : null;
    if (
      !ctx ||
      !ctx.enabled ||
      ctx.site_status !== 'verified' ||
      (ctx.resource_id && (ctx.state !== 'active' || !ctx.monitored))
    ) {
      await engineDb.completeJob(deps.db, job.id, worker);
      return { status: 'skipped', reason: ctx ? 'not_runnable' : 'check_missing' };
    }
    if (ctx.kind === 'prs' && !ctx.resource_id) return await runSitemap(deps, job, worker, ctx);

    let ex: Executed;
    switch (ctx.kind) {
      case 'url':
        ex = await execUrl(deps, ctx);
        break;
      case 'seo':
        ex = await execSeo(deps, ctx);
        break;
      case 'img':
        ex = await execImg(deps, ctx);
        break;
      case 'rdr':
        ex = await execRdr(deps, ctx);
        break;
      default:
        ex = { run: { kind: 'pass', findings: [] } }; // per-resource prs is handled by the sitemap job
    }
    // control probes run before the transaction (network I/O), and only when a failure is about to be confirmed
    const canaryOk =
      ex.run.kind === 'fail' && parseConfirmAttempt(job.dedupe_key) !== null && deps.canary
        ? await deps.canary()
        : true;
    const result = await deps.db.transaction(async (tx) => {
      if (!(await engineDb.completeJob(tx, job.id, worker))) return null; // lease lost: another worker owns it
      return settle(deps, tx, job, ctx, ex, canaryOk);
    });
    if (!result) return { status: 'skipped', reason: 'lease_lost' };
    return { status: 'done', kind: ctx.kind, run: ex.run.kind, ...result };
  } catch (e) {
    return failure(deps, job, worker, e);
  }
}

export async function failure(
  deps: EngineDeps,
  job: JobRow,
  worker: string,
  e: unknown,
): Promise<JobOutcome> {
  const msg = e instanceof Error ? e.message : String(e);
  deps.onError?.(job, e);
  let final: 'queued' | 'dead' | null = null;
  try {
    final = await engineDb.failJob(deps.db, job.id, worker, msg);
    if (final === 'dead') {
      await engineDb.writeAudit(deps.db, {
        orgId: job.org_id,
        actorType: 'system',
        action: 'job.dead',
        targetType: 'job',
        targetId: job.id,
        data: { kind: job.kind, error: msg.slice(0, 300) },
      });
      await deps.onDead?.(job, msg);
    }
  } catch {
    // database unavailable: the lease expires and claim_jobs reclaims the job
  }
  if (e instanceof InfraError && e.retryAt) void e.retryAt;
  return { status: 'failed', error: msg, final };
}

export type { CheckKind };
