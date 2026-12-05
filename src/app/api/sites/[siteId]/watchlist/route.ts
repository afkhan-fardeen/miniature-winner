import { NextResponse } from 'next/server';
import { getServices } from '@/app/_data';
import { suggestWatchlist } from '@/app/_data/watchlist';
import { can } from '@/lib/auth';
import { getSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAP = { starter: 25, growth: 100, scale: 250 } as const;
const noStore = { 'cache-control': 'no-store' } as const;

async function ctx(siteId: string) {
  if (!UUID.test(siteId) || !(await getSession())) return null;
  const { repo } = await getServices();
  const [site, org] = await Promise.all([repo.getSite(siteId), repo.getOrg()]);
  return site ? { repo, org, site } : null;
}

/** Candidates, the current selection, the plan cap and a suggested starting set. */
export async function GET(_req: Request, { params }: { params: Promise<{ siteId: string }> }) {
  const c = await ctx((await params).siteId);
  if (!c) return NextResponse.json({ ok: false }, { status: 404, headers: noStore });
  const candidates = await c.repo.listWatchlistCandidates(c.site.id);
  const billing = await c.repo.getBilling();
  const cap = CAP[billing.plan.tier] ?? CAP.starter;
  return NextResponse.json(
    {
      ok: true,
      cap,
      selected: candidates.filter((x) => x.isWatchlisted).map((x) => x.resourceId),
      suggested: suggestWatchlist(candidates, cap),
      candidates,
    },
    { headers: noStore },
  );
}

/** PUT { resourceIds: string[] } replaces the watchlist (members and above; the cap is enforced by the repository). */
export async function PUT(req: Request, { params }: { params: Promise<{ siteId: string }> }) {
  const c = await ctx((await params).siteId);
  if (!c) return NextResponse.json({ ok: false }, { status: 404, headers: noStore });
  if (!can(c.org.role, 'edit_watchlist'))
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403, headers: noStore });
  let body: { resourceIds?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'bad_json' }, { status: 400, headers: noStore });
  }
  const ids = Array.isArray(body.resourceIds) ? body.resourceIds : null;
  if (!ids || ids.length > 250 || !ids.every((x) => typeof x === 'string' && UUID.test(x)))
    return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400, headers: noStore });
  const r = await c.repo.saveWatchlist(c.site.id, ids as string[]);
  return NextResponse.json(r, { status: r.ok ? 200 : 409, headers: noStore });
}
