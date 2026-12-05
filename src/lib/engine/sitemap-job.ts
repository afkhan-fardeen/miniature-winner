/** Site-level jobs: sitemap diff (PRS) with resource discovery, and products.json ingestion. */
import { createHash } from 'node:crypto';
import { engineDb } from '@/lib/db';
import type { Queryable } from '@/lib/db/queryable';
import type { JobRow } from '@/lib/db/types';
import type { EngineDeps } from './deps';
import { InfraError } from './detect';
import { fingerprint, subjectPath } from './fingerprint';
import { countPasses, raiseIssue, type IssueScope } from './issues';
import { diffSitemap, parseSitemap, sitemapKind, type SitemapKind } from './sitemap';
import { checksForResource, firstDueAt, PRIORITY } from './schedule';
import { confirmKey, dayStartPassed, type CheckContext } from './store';
import type { JobOutcome } from './process';
import { doFetch, failure, polite, siteHosts, siteSettings } from './process';

interface KnownRow {
  id: string;
  path: string;
  watchlisted: boolean;
  state: string;
  last: Date | null;
}

interface ChildResult {
  url: string;
  kind: SitemapKind;
  ok: boolean;
  reason?: string;
  paths?: Set<string>;
}

const hashSet = (s: Iterable<string>) =>
  createHash('sha256')
    .update([...s].sort().join('\n'))
    .digest('hex');

function handleOf(path: string): string | null {
  const m = /^\/(?:products|collections|pages)\/([^/?#]+)/.exec(path);
  return m ? m[1]! : null;
}

async function fetchXml(deps: EngineDeps, ctx: CheckContext, url: string) {
  await polite(deps, ctx.domain);
  return doFetch(deps, ctx, url, {
    maxBodyBytes: deps.cfg.SITEMAP_MAX_BYTES,
    totalTimeoutMs: deps.cfg.TIMEOUT_SITEMAP_S * 1000,
    headersTimeoutMs: 10_000,
    connectTimeoutMs: 5000,
  });
}

function pathsOf(locs: string[], hosts: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const l of locs) {
    try {
      if (hosts.has(new URL(l).hostname.toLowerCase())) out.add(subjectPath(l));
    } catch {
      // ignore malformed loc
    }
  }
  return out;
}

/** Create checks for new resources spread over their first window, then recompute the plan cap. */
export async function scheduleResources(
  tx: Queryable,
  deps: EngineDeps,
  c: { orgId: string; siteId: string; navPaths: string[] },
  rows: {
    id: string;
    path: string;
    kind: 'product' | 'collection' | 'page';
    watchlisted: boolean;
  }[],
): Promise<void> {
  if (rows.length === 0) return;
  const now = deps.now();
  const ids: string[] = [];
  const kinds: string[] = [];
  const ivl: number[] = [];
  const prio: number[] = [];
  const due: string[] = [];
  for (const r of rows) {
    const important = r.path === '/' || c.navPaths.includes(r.path);
    for (const s of checksForResource({ kind: r.kind, watchlisted: r.watchlisted, important })) {
      ids.push(r.id);
      kinds.push(s.kind);
      ivl.push(s.intervalSeconds);
      prio.push(s.priority);
      // first scan within minutes (D11): spread over at most 4 minutes, then the normal interval applies
      due.push(firstDueAt(now, r.id, Math.min(s.intervalSeconds, 240)).toISOString());
    }
  }
  await tx.query(
    `insert into public.checks (site_id, org_id, resource_id, kind, interval_seconds, priority, next_due_at)
     select $1::uuid, $2::uuid, t.rid, t.k::check_kind, t.i, t.p::smallint, t.d::timestamptz
       from unnest($3::uuid[], $4::text[], $5::int[], $6::int[], $7::text[]) as t(rid, k, i, p, d)
     on conflict (resource_id, kind) do nothing`,
    [c.siteId, c.orgId, ids, kinds, ivl, prio, due],
  );
  await tx.query('select app.apply_url_cap($1::uuid)', [c.siteId]);
}

async function upsertResources(
  tx: Queryable,
  c: { orgId: string; siteId: string },
  kind: 'product' | 'collection' | 'page',
  paths: string[],
  source: 'sitemap' | 'products_json' | 'manual',
): Promise<{ id: string; path: string; watchlisted: boolean; isNew: boolean }[]> {
  if (paths.length === 0) return [];
  const handles = paths.map((p) => handleOf(p));
  const r = await tx.query<{ id: string; path: string; watchlisted: boolean; isnew: boolean }>(
    `insert into public.resources (site_id, org_id, kind, url_path, handle, source, last_in_sitemap_at)
     select $1::uuid, $2::uuid, $3::resource_kind, t.p, t.h, $4::resource_source,
            case when $4::text = 'sitemap' then now() else null end
       from unnest($5::text[], $6::text[]) as t(p, h)
     on conflict (site_id, url_path) do update set
       last_seen_at = now(),
       last_in_sitemap_at = case when $4::text = 'sitemap' then now() else public.resources.last_in_sitemap_at end,
       state = case when public.resources.state = 'missing' and $4::text = 'sitemap' then 'active'::resource_state else public.resources.state end,
       source = case when $4::text = 'products_json' then 'products_json'::resource_source else public.resources.source end
     returning id::text as id, url_path as path, is_watchlisted as watchlisted, (xmax = 0) as isnew`,
    [c.siteId, c.orgId, kind, source, paths, handles],
  );
  return r.rows.map((x) => ({
    id: x.id,
    path: x.path,
    watchlisted: x.watchlisted,
    isNew: x.isnew,
  }));
}

/** PRS job: sitemap index and child diffs (PRS-01..PRS-11). */
export async function runSitemap(
  deps: EngineDeps,
  job: JobRow,
  worker: string,
  ctx: CheckContext,
): Promise<JobOutcome> {
  try {
    const hosts = new Set(siteHosts(ctx).map((h) => h.toLowerCase()));
    const children: ChildResult[] = [];
    let indexFailed: string | null = null;
    let blocked: { retryAfterMs?: number; kind: string } | null = null;

    const idx = await fetchXml(deps, ctx, `https://${ctx.domain}/sitemap.xml`);
    const handleRes = (r: typeof idx.res): { xml: string } | { fail: string } => {
      if (!r.ok) {
        if (r.reason === 'deferred') throw new InfraError('fetch_deferred', r.retryAt);
        return { fail: r.reason };
      }
      if (r.outcome === 'blocked' || r.outcome === 'locked' || r.outcome === 'inconclusive') {
        blocked = {
          kind: r.outcome,
          ...(r.retryAfterMs !== undefined ? { retryAfterMs: r.retryAfterMs } : {}),
        };
        return { fail: r.outcome };
      }
      if (r.status !== 200) return { fail: `http_${r.status}` };
      return { xml: r.body };
    };
    const first = handleRes(idx.res);
    if ('fail' in first) indexFailed = first.fail;
    else {
      const p = parseSitemap(first.xml);
      if (!p.ok) indexFailed = p.reason;
      else if (p.value.type === 'urlset') {
        children.push({
          url: `https://${ctx.domain}/sitemap.xml`,
          kind: 'page',
          ok: true,
          paths: pathsOf(p.value.locs, hosts),
        });
      } else {
        for (const loc of p.value.locs.slice(0, 50)) {
          const kind = sitemapKind(loc);
          if (kind === 'other' || kind === 'blog') continue;
          if (!hosts.has(new URL(loc).hostname.toLowerCase())) continue;
          const r = await fetchXml(deps, ctx, loc);
          const h = handleRes(r.res);
          if ('fail' in h) {
            children.push({ url: loc, kind, ok: false, reason: h.fail });
            continue;
          }
          const c = parseSitemap(h.xml);
          children.push(
            c.ok
              ? { url: loc, kind, ok: true, paths: pathsOf(c.value.locs, hosts) }
              : { url: loc, kind, ok: false, reason: c.reason },
          );
        }
      }
    }

    // Read-only planning and verification fetches happen BEFORE the transaction: no network I/O while rows are locked.
    const now0 = deps.now();
    interface ChildPlan {
      byPath: Map<string, KnownRow>;
      diff: ReturnType<typeof diffSitemap>;
      hash: string;
      prevSnap: { content_hash: string; fetched_at: Date } | undefined;
      verified: Map<string, { status: number; live: boolean } | null>;
    }
    const plans = new Map<string, ChildPlan>();
    if (!blocked) {
      for (const ch of children) {
        if (!ch.ok) continue;
        const next = ch.paths!;
        const resKind = ch.kind === 'blog' || ch.kind === 'other' ? 'page' : ch.kind;
        const known = await deps.db.query<KnownRow>(
          `select id::text as id, url_path as path, is_watchlisted as watchlisted, state::text as state, last_in_sitemap_at as last
             from public.resources
            where site_id = $1::uuid and kind = $2::resource_kind and source in ('sitemap', 'products_json') and state in ('active', 'missing')`,
          [ctx.site_id, resKind],
        );
        const byPath = new Map(known.rows.map((r) => [r.path, r]));
        const prevActive = new Set(
          known.rows.filter((r) => r.state === 'active' && r.last !== null).map((r) => r.path),
        );
        const diff = diffSitemap(prevActive, next, {
          ratio: deps.cfg.SITEMAP_VANISH_RATIO,
          min: deps.cfg.SITEMAP_VANISH_MIN,
        });
        const prevSnap = (
          await deps.db.query<{ content_hash: string; fetched_at: Date }>(
            `select content_hash, fetched_at from public.sitemap_snapshots where site_id = $1::uuid and sitemap_url = $2::text order by fetched_at desc, id limit 1`,
            [ctx.site_id, ch.url],
          )
        ).rows[0];
        const verified = new Map<string, { status: number; live: boolean } | null>();
        if (!diff.suspect) {
          // a candidate needs two successful fetches at least SITEMAP_RECHECK_MIN apart, then a GET of the page itself
          for (const path of diff.removed) {
            const res = byPath.get(path);
            if (!res || verified.size >= 20) continue;
            const prior = await deps.db.query(
              `select 1 from public.sitemap_diffs d join public.sitemap_snapshots sn on sn.id = d.snapshot_id
                where d.site_id = $1::uuid and d.url_path = $2::text and d.change = 'removed' and sn.sitemap_url = $3::text
                  and sn.fetched_at <= now() - make_interval(mins => $4::int)
                  and sn.fetched_at > coalesce($5::timestamptz, '-infinity'::timestamptz) limit 1`,
              [ctx.site_id, path, ch.url, deps.cfg.SITEMAP_RECHECK_MIN, res.last],
            );
            if (prior.rows.length === 0) continue;
            await polite(deps, ctx.domain);
            const { res: pr } = await doFetch(deps, ctx, `https://${ctx.domain}${path}`, {
              onOverflow: 'truncate',
              maxBodyBytes: 200_000,
              totalTimeoutMs: deps.cfg.TIMEOUT_PAGE_S * 1000,
            });
            verified.set(
              path,
              pr.ok && pr.outcome === 'ok'
                ? { status: pr.status, live: pr.status >= 200 && pr.status < 300 }
                : null,
            );
          }
        }
        plans.set(ch.url, { byPath, diff, hash: hashSet(next), prevSnap, verified });
      }
    }
    void now0;

    const outcome = await deps.db.transaction(async (tx) => {
      if (!(await engineDb.completeJob(tx, job.id, worker))) return null;
      const now = deps.now();
      const st = siteSettings(ctx);
      const base = {
        orgId: ctx.org_id,
        siteId: ctx.site_id,
        checkId: ctx.check_id,
        resourceId: null,
        jobId: job.id,
        attempt: job.attempts,
      };
      const scopeFor = (
        resourceId: string | null,
        path: string | null,
        important: boolean,
      ): IssueScope => ({
        orgId: ctx.org_id,
        siteId: ctx.site_id,
        resourceId,
        domain: ctx.domain,
        path,
        important,
        check: 'prs',
        overrides: st.overrides,
      });
      let raised = 0;

      if (blocked) {
        await engineDb.insertCheckResult(tx, {
          ...base,
          outcome: 'error',
          errorCode: (blocked as { kind: string }).kind,
        });
        if ((blocked as { kind: string }).kind === 'blocked') {
          await engineDb.penalizeHost(
            tx,
            ctx.domain,
            Math.ceil(((blocked as { retryAfterMs?: number }).retryAfterMs ?? 60_000) / 1000),
          );
        }
        return { raised, status: 'blocked' };
      }

      let failures = indexFailed ? 1 : 0;
      const anomaly = async (sub: string, why: string) => {
        await raiseIssue(
          tx,
          scopeFor(null, null, false),
          {
            code: 'PRS.SITEMAP_ANOMALY',
            subject: subject(sub),
            transient: false,
            detail: { reason: why },
          },
          now,
        );
        raised++;
      };
      const subject = (u: string) => subjectPath(u);
      // A failing index or child is never a disappearance. Persisting across two runs raises one Warning.
      if (indexFailed && ctx.consecutive_failures >= 1)
        await anomaly(`https://${ctx.domain}/sitemap.xml`, indexFailed);

      for (const ch of children) {
        if (!ch.ok) {
          failures++;
          if (ctx.consecutive_failures >= 1) await anomaly(ch.url, ch.reason ?? 'fetch_failed');
          continue;
        }
        const next = ch.paths!;
        const resKind = ch.kind === 'blog' || ch.kind === 'other' ? 'page' : ch.kind;
        const plan = plans.get(ch.url)!;
        const { byPath, diff, hash: h, prevSnap } = plan;
        if (diff.suspect) {
          const marker = `suspect:${h}`;
          await tx.query(
            `insert into public.sitemap_snapshots (site_id, org_id, sitemap_url, url_count, content_hash, removed_count) values ($1::uuid, $2::uuid, $3, $4, $5, $6)`,
            [ctx.site_id, ctx.org_id, ch.url, next.size, marker, diff.removed.length],
          );
          const p = prevSnap;
          if (
            p &&
            p.content_hash === marker &&
            now.getTime() - p.fetched_at.getTime() >= deps.cfg.CONFIRM_DELAY_S * 1000 - 5000
          ) {
            await anomaly(ch.url, 'sitemap_shrank');
          } else {
            await engineDb.enqueueConfirmation(
              tx,
              ctx.check_id,
              confirmKey(1, now),
              deps.cfg.CONFIRM_DELAY_S,
            );
          }
          continue; // no resource changes and no PRS issues from a suspect fetch
        }

        const snap = await tx.query<{ id: string }>(
          `insert into public.sitemap_snapshots (site_id, org_id, sitemap_url, url_count, content_hash, added_count, removed_count)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7) returning id::text as id`,
          [ctx.site_id, ctx.org_id, ch.url, next.size, h, diff.added.length, diff.removed.length],
        );
        const snapId = snap.rows[0]!.id;
        const changes = [
          ...diff.removed.map((p) => ['removed', p] as const),
          ...diff.added.slice(0, 1000).map((p) => ['added', p] as const),
        ];
        if (changes.length) {
          await tx.query(
            `insert into public.sitemap_diffs (snapshot_id, site_id, org_id, url_path, change)
             select $1::uuid, $2::uuid, $3::uuid, t.p, t.c from unnest($4::text[], $5::text[]) as t(p, c)`,
            [snapId, ctx.site_id, ctx.org_id, changes.map((c) => c[1]), changes.map((c) => c[0])],
          );
        }

        // present URLs: refresh last seen, revive missing ones, and discover new ones
        const present = [...next];
        for (let i = 0; i < present.length; i += 5000) {
          await tx.query(
            `update public.resources set last_seen_at = now(), last_in_sitemap_at = now(),
                    state = case when state = 'missing' then 'active'::resource_state else state end
              where site_id = $1::uuid and url_path = any($2::text[]) and state in ('active', 'missing')`,
            [ctx.site_id, present.slice(i, i + 5000)],
          );
        }
        const fresh: {
          id: string;
          path: string;
          kind: 'product' | 'collection' | 'page';
          watchlisted: boolean;
        }[] = [];
        for (let i = 0; i < diff.added.length; i += 2000) {
          const rows = await upsertResources(
            tx,
            { orgId: ctx.org_id, siteId: ctx.site_id },
            resKind,
            diff.added.slice(i, i + 2000),
            'sitemap',
          );
          for (const r of rows) if (r.isNew) fresh.push({ ...r, kind: resKind });
        }
        await scheduleResources(
          tx,
          deps,
          { orgId: ctx.org_id, siteId: ctx.site_id, navPaths: st.navPaths },
          fresh,
        );

        // passes for PRS issues whose resource is back in the sitemap (PRS-08)
        const back = await tx.query<{ rid: string; path: string }>(
          `select distinct i.resource_id::text as rid, r.url_path as path
             from public.issues i join public.resources r on r.id = i.resource_id
            where i.site_id = $1::uuid and i.evidence->>'check' = 'prs' and i.status in ('new', 'open', 'acknowledged')
              and r.url_path = any($2::text[])`,
          [ctx.site_id, present.slice(0, 5000)],
        );
        for (const b of back.rows) {
          const res = byPath.get(b.path);
          await countPasses(
            tx,
            scopeFor(b.rid, b.path, Boolean(res?.watchlisted) || b.path === '/'),
            new Set(),
            now,
          );
        }

        // removed URLs verified before the transaction (see plan.verified)
        for (const [path, v] of plan.verified) {
          const res = byPath.get(path)!;
          if (!v) continue; // blocked or unreachable: try again next run
          const important = res.watchlisted || path === '/' || st.navPaths.includes(path);
          if (v.status === 404 || v.status === 410) {
            await raiseIssue(
              tx,
              scopeFor(res.id, path, important),
              { code: 'PRS.GONE', subject: path, transient: false, detail: { status: v.status } },
              now,
            );
            await tx.query(`update public.resources set state = 'missing' where id = $1::uuid`, [
              res.id,
            ]);
            raised++;
          } else if (v.live) {
            await raiseIssue(
              tx,
              scopeFor(res.id, path, important),
              {
                code: 'PRS.SITEMAP_ONLY_MISSING',
                subject: path,
                transient: false,
                detail: { status: v.status },
              },
              now,
            );
            raised++;
          }
        }
      }

      // home page is monitored even though Shopify sitemaps may not list it
      if (children.some((c) => c.ok)) {
        const home = await upsertResources(
          tx,
          { orgId: ctx.org_id, siteId: ctx.site_id },
          'page',
          ['/'],
          'manual',
        );
        await scheduleResources(
          tx,
          deps,
          { orgId: ctx.org_id, siteId: ctx.site_id, navPaths: st.navPaths },
          home.filter((r) => r.isNew).map((r) => ({ ...r, kind: 'page' as const })),
        );
      }

      // daily products.json refresh (one job per site per UTC day; the unique key makes this idempotent)
      const day = now.toISOString().slice(0, 10);
      await tx.query(
        `insert into public.jobs (org_id, site_id, kind, host, priority, dedupe_key, payload)
         values ($1::uuid, $2::uuid, 'discovery', $3, $4, $5, '{"page":1}'::jsonb) on conflict (dedupe_key) do nothing`,
        [ctx.org_id, ctx.site_id, ctx.domain, PRIORITY.P1, `discovery:${ctx.site_id}:${day}:1`],
      );

      if (failures > 0) {
        await engineDb.insertCheckResult(tx, {
          ...base,
          outcome: 'error',
          errorCode: 'sitemap_fetch',
          observed: {
            failed: children.filter((c) => !c.ok).map((c) => ({ url: c.url, reason: c.reason })),
            indexFailed,
          },
        });
        await engineDb.updateCheckSummary(tx, ctx.check_id, { outcome: 'error', httpStatus: null });
      } else {
        if (ctx.last_outcome !== 'ok' || (await dayStartPassed(tx, ctx.last_run_at))) {
          await engineDb.insertCheckResult(tx, {
            ...base,
            outcome: 'ok',
            observed: { children: children.length },
          });
        }
        await engineDb.updateCheckSummary(tx, ctx.check_id, { outcome: 'ok', httpStatus: 200 });
      }
      await engineDb.bumpDailyStats(tx, {
        siteId: ctx.site_id,
        orgId: ctx.org_id,
        kind: 'prs',
        runs: 1,
        failures: failures > 0 ? 1 : 0,
      });
      return { raised, status: failures > 0 ? 'error' : 'ok' };
    });
    if (!outcome) return { status: 'skipped', reason: 'lease_lost' };
    return {
      status: 'done',
      kind: 'prs',
      run: outcome.status === 'ok' ? 'pass' : outcome.status === 'blocked' ? 'blocked' : 'fail',
      issues: outcome.raised,
      resolved: 0,
    };
  } catch (e) {
    return failure(deps, job, worker, e);
  }
}

interface ProductsJson {
  products?: { handle?: string; images?: { src?: string; position?: number }[] }[];
  collections?: { handle?: string }[];
}

/**
 * Discovery job: one page of /products.json (default) or /collections.json (`payload.resource = 'collections'`),
 * resources and images, then the next page. A missing, blocked or non-JSON file means sitemap-only mode and is never
 * an error. After the last products page the collections feed is queued; both feeds are idempotent upserts.
 */
export async function runDiscovery(
  deps: EngineDeps,
  job: JobRow,
  worker: string,
): Promise<JobOutcome> {
  try {
    const payload = (job.payload ?? {}) as { page?: number; resource?: string };
    const page = Math.max(1, Number(payload.page ?? 1));
    const feed: 'products' | 'collections' =
      payload.resource === 'collections' ? 'collections' : 'products';
    const row = await deps.db.query<{
      domain: string;
      settings: unknown;
      org_id: string;
      status: string;
    }>(
      `select domain, settings, org_id::text as org_id, status::text as status from public.sites where id = $1::uuid`,
      [job.site_id],
    );
    const site = row.rows[0];
    if (!site || site.status !== 'verified') {
      await engineDb.completeJob(deps.db, job.id, worker);
      return { status: 'skipped', reason: 'site_not_runnable' };
    }
    const ctx = { domain: site.domain, settings: site.settings as never };
    await polite(deps, site.domain);
    const { res } = await doFetch(
      deps,
      ctx,
      `https://${site.domain}/${feed}.json?limit=250&page=${page}`,
      {
        maxBodyBytes: 20 * 1024 * 1024,
        totalTimeoutMs: deps.cfg.TIMEOUT_PAGE_S * 1000,
      },
    );
    let products: NonNullable<ProductsJson['products']> | null = null;
    if (res.ok && res.status === 200 && res.outcome === 'ok') {
      try {
        const j = JSON.parse(res.body) as ProductsJson;
        const list = feed === 'collections' ? j.collections : j.products;
        if (Array.isArray(list)) products = list as NonNullable<ProductsJson['products']>;
      } catch {
        products = null; // HTML or malformed: fall back to sitemap-only mode
      }
    } else if (!res.ok && res.reason === 'deferred') {
      throw new InfraError('fetch_deferred', res.retryAt);
    }
    const st = siteSettings({ settings: site.settings as never });
    const n = await deps.db.transaction(async (tx) => {
      if (!(await engineDb.completeJob(tx, job.id, worker))) return -1;
      if (feed === 'products' && page === 1) {
        // Internal signal for scan progress and support; engine-only table.
        await tx.query(
          `insert into public.system_flags (key, value) values ($1::text, $2::jsonb)
           on conflict (key) do update set value = excluded.value, updated_at = now()`,
          [
            `discovery.${job.site_id}`,
            JSON.stringify({
              mode: products && products.length > 0 ? 'products_json' : 'sitemap_only',
              at: deps.now().toISOString(),
            }),
          ],
        );
      }
      if (!products || products.length === 0) return 0;
      const items = products.filter(
        (p) => typeof p.handle === 'string' && p.handle.length > 0 && p.handle.length < 200,
      );
      const paths = items.map((p) => `/${feed}/${encodeURI(p.handle!)}`);
      const rows = await upsertResources(
        tx,
        { orgId: site.org_id, siteId: job.site_id },
        feed === 'collections' ? 'collection' : 'product',
        paths,
        'products_json',
      );
      const idByPath = new Map(rows.map((r) => [r.path, r.id]));
      const rid: string[] = [];
      const src: string[] = [];
      const pos: number[] = [];
      const host: string[] = [];
      items.forEach((p, i) => {
        const id = idByPath.get(paths[i]!);
        if (!id || feed !== 'products') return;
        (p.images ?? []).slice(0, deps.cfg.IMAGES_PER_PRODUCT).forEach((im, k) => {
          if (!im.src || im.src.length > 2048) return;
          try {
            const h = new URL(im.src).hostname;
            rid.push(id);
            src.push(im.src);
            pos.push(typeof im.position === 'number' ? im.position : k);
            host.push(h);
          } catch {
            // skip unparseable image URL
          }
        });
      });
      const ids = feed === 'products' ? rows.map((r) => r.id) : [];
      if (ids.length)
        await tx.query('delete from public.resource_assets where resource_id = any($1::uuid[])', [
          ids,
        ]);
      if (rid.length) {
        await tx.query(
          `insert into public.resource_assets (resource_id, site_id, org_id, image_url, position, host)
           select t.r, $1::uuid, $2::uuid, t.s, t.p::smallint, t.h from unnest($3::uuid[], $4::text[], $5::int[], $6::text[]) as t(r, s, p, h)
           on conflict (resource_id, image_url) do nothing`,
          [job.site_id, site.org_id, rid, src, pos, host],
        );
      }
      await scheduleResources(
        tx,
        deps,
        { orgId: site.org_id, siteId: job.site_id, navPaths: st.navPaths },
        rows
          .filter((r) => r.isNew)
          .map((r) => ({
            ...r,
            kind: feed === 'collections' ? ('collection' as const) : ('product' as const),
          })),
      );
      const day = deps.now().toISOString().slice(0, 10);
      const queue = async (resource: 'products' | 'collections', pg: number) =>
        tx.query(
          `insert into public.jobs (org_id, site_id, kind, host, priority, dedupe_key, payload)
           values ($1::uuid, $2::uuid, 'discovery', $3, $4, $5, $6::jsonb) on conflict (dedupe_key) do nothing`,
          [
            site.org_id,
            job.site_id,
            site.domain,
            PRIORITY.P1,
            resource === 'products'
              ? `discovery:${job.site_id}:${day}:${pg}`
              : `discovery:${job.site_id}:${day}:c${pg}`,
            JSON.stringify({ page: pg, resource }),
          ],
        );
      if (products.length >= 250 && page < 200) await queue(feed, page + 1);
      else if (feed === 'products') await queue('collections', 1);
      return items.length;
    });
    if (n === -1) return { status: 'skipped', reason: 'lease_lost' };
    return { status: 'done', kind: 'discovery', issues: 0, resolved: 0 };
  } catch (e) {
    return failure(deps, job, worker, e);
  }
}

export { fingerprint };
