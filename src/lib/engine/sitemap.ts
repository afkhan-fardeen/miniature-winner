import { ENGINE } from './config';

export interface ParsedSitemap {
  type: 'index' | 'urlset';
  /** Child sitemap URLs (index) or page URLs (urlset), de-duplicated, in document order. */
  locs: string[];
  lastmod: Map<string, string>;
  truncated: boolean;
}

export type SitemapParse = { ok: true; value: ParsedSitemap } | { ok: false; reason: string };

/**
 * Streaming-friendly regex parse of a sitemap or sitemap index. Malformed or truncated XML (no closing root tag)
 * is a failure, never a partial set (PRS-05). Caps at SITEMAP_MAX_URLS.
 */
export function parseSitemap(xml: string, maxUrls = ENGINE.SITEMAP_MAX_URLS): SitemapParse {
  const head = xml.slice(0, 2000).toLowerCase();
  const isIndex = /<sitemapindex[\s>]/.test(head);
  const isSet = /<urlset[\s>]/.test(head);
  if (!isIndex && !isSet) return { ok: false, reason: 'not_sitemap' };
  const root = isIndex ? 'sitemapindex' : 'urlset';
  if (!new RegExp(`</${root}\\s*>\\s*$`, 'i').test(xml)) return { ok: false, reason: 'truncated' };
  const tag = isIndex ? 'sitemap' : 'url';
  const seen = new Set<string>();
  const locs: string[] = [];
  const lastmod = new Map<string, string>();
  let truncated = false;
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`, 'gi');
  let opened = 0;
  for (const m of xml.matchAll(new RegExp(`<${tag}\\b`, 'gi'))) {
    void m;
    opened++;
  }
  let m: RegExpExecArray | null;
  let closed = 0;
  while ((m = re.exec(xml))) {
    closed++;
    const loc = /<loc>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/loc>/i.exec(m[1]!);
    if (!loc) return { ok: false, reason: 'malformed' };
    const url = loc[1]!.trim().replace(/&amp;/g, '&');
    if (seen.has(url)) continue;
    seen.add(url);
    if (locs.length >= maxUrls) {
      truncated = true;
      continue;
    }
    locs.push(url);
    const lm = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i.exec(m[1]!);
    if (lm) lastmod.set(url, lm[1]!);
  }
  if (opened !== closed) return { ok: false, reason: 'malformed' };
  return { ok: true, value: { type: isIndex ? 'index' : 'urlset', locs, lastmod, truncated } };
}

export type SitemapKind = 'product' | 'collection' | 'page' | 'blog' | 'other';

/** Shopify names child sitemaps sitemap_products_1.xml, sitemap_collections_1.xml, sitemap_pages_1.xml, sitemap_blogs_1.xml. */
export function sitemapKind(url: string): SitemapKind {
  const m = /sitemap_(products|collections|pages|blogs)/i.exec(url);
  if (!m) return 'other';
  return (
    { products: 'product', collections: 'collection', pages: 'page', blogs: 'blog' } as const
  )[m[1]!.toLowerCase() as 'products'];
}

export interface SitemapDiff {
  added: string[];
  removed: string[];
  /** True when the vanish breaker trips: more than max(SITEMAP_VANISH_MIN, ratio * previous) vanished, or the set is empty. */
  suspect: boolean;
}

/** Diff of path sets for one child sitemap with the circuit breaker (PRS-06). */
export function diffSitemap(
  prev: ReadonlySet<string>,
  next: ReadonlySet<string>,
  cfg: { ratio: number; min: number } = {
    ratio: ENGINE.SITEMAP_VANISH_RATIO,
    min: ENGINE.SITEMAP_VANISH_MIN,
  },
): SitemapDiff {
  const added = [...next].filter((p) => !prev.has(p)).sort();
  const removed = [...prev].filter((p) => !next.has(p)).sort();
  const threshold = Math.max(cfg.min, Math.ceil(cfg.ratio * prev.size));
  const suspect = (prev.size > 0 && next.size === 0) || removed.length > threshold;
  return { added, removed, suspect };
}
