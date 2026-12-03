import { createHash } from 'node:crypto';
import type { Finding } from './types';

/** Parsed, normalised SEO fields. `null` means absent; `''` means present but empty (SEO-02). */
export interface SeoFields {
  title: string | null;
  description: string | null;
  canonical: string | null;
  /** Sorted, de-duplicated tokens from meta robots and googlebot. */
  robots: string[];
  /** Sorted, de-duplicated tokens from X-Robots-Tag. */
  xrobots: string[];
  /** More than one canonical link was present (SEO-03); the first is used. */
  multipleCanonicals: boolean;
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  copy: '©',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** Entities decoded, NFC, zero-width removed, whitespace collapsed and trimmed. Case is kept. */
export function normaliseText(s: string): string {
  return decodeEntities(s)
    .normalize('NFC')
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function headOf(html: string): string {
  const end = html.search(/<\/head\s*>/i);
  const head = end === -1 ? html : html.slice(0, end);
  return head
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<svg[\s\S]*?<\/svg\s*>/gi, '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style[\s\S]*?<\/style\s*>/gi, '');
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  const inner = tag.replace(/^<\w+/, '').replace(/\/?>$/, '');
  while ((m = re.exec(inner))) {
    const k = m[1]!.toLowerCase();
    if (!(k in out)) out[k] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return out;
}

function tokens(v: string): string[] {
  return v
    .toLowerCase()
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}
const uniqSorted = (a: string[]) => [...new Set(a)].sort();

/** Canonical: resolve against the final URL, drop fragment and default port, lowercase host. Keep path and query. */
export function normaliseCanonical(href: string, finalUrl: string): string | null {
  try {
    const u = new URL(decodeEntities(href).trim(), finalUrl);
    u.hash = '';
    u.hostname = u.hostname.toLowerCase();
    return u.toString();
  } catch {
    return null;
  }
}

/** Extracts and normalises the monitored fields from `<head>` only (SEO-01, SEO-02, SEO-03, SEO-07). */
export function extractSeo(
  html: string,
  headers: Record<string, string>,
  finalUrl: string,
): SeoFields {
  const head = headOf(html);
  const t = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head);
  const title = t ? normaliseText(t[1]!) : null;

  let description: string | null = null;
  const robots: string[] = [];
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const name = (a['name'] ?? '').toLowerCase();
    if (name === 'description' && description === null)
      description = normaliseText(a['content'] ?? '');
    if (name === 'robots' || name === 'googlebot') robots.push(...tokens(a['content'] ?? ''));
  }

  const canon: string[] = [];
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (
      (a['rel'] ?? '').toLowerCase().split(/\s+/).includes('canonical') &&
      a['href'] !== undefined
    )
      canon.push(a['href']);
  }
  const canonical = canon.length ? normaliseCanonical(canon[0]!, finalUrl) : null;

  return {
    title,
    description,
    canonical,
    robots: uniqSorted(robots),
    xrobots: uniqSorted(tokens(headers['x-robots-tag'] ?? '')),
    multipleCanonicals: new Set(canon).size > 1,
  };
}

/** SHA-256 over canonical JSON with a fixed key order: only monitored fields, so page noise never changes it (SEO-07). */
export function seoHash(f: SeoFields): string {
  const json = JSON.stringify({
    v: 1,
    title: f.title,
    description: f.description,
    canonical: f.canonical,
    robots: f.robots,
    xrobots: f.xrobots,
  });
  return createHash('sha256').update(json).digest('hex');
}

/** The stored snapshot shape (seo_snapshots table). `robots` there is the union of meta and header tokens. */
export interface SeoSnapshot {
  title: string | null;
  description: string | null;
  canonical: string | null;
  robots: string[];
}

export function toSnapshot(f: SeoFields): SeoSnapshot {
  return {
    title: f.title,
    description: f.description,
    canonical: f.canonical,
    robots: uniqSorted([...f.robots, ...f.xrobots]),
  };
}

export type SeoField = 'title' | 'description' | 'canonical' | 'robots';

export interface SeoDiffContext {
  /** Hosts counted as on-domain for canonical checks. */
  siteHosts: Iterable<string>;
  /** Fields the merchant chose to ignore (SEO-08). */
  ignoredFields?: Iterable<SeoField>;
  /** Fields changing in VOLATILE_CHANGES of the last VOLATILE_WINDOW snapshots. */
  volatileFields?: Iterable<SeoField>;
}

const strip = (h: string) => h.toLowerCase().replace(/^www\./, '');

/** Field-by-field diff of a confirmed new value against the accepted snapshot. */
export function diffSeo(prev: SeoSnapshot, next: SeoFields, ctx: SeoDiffContext): Finding[] {
  const nextSnap = toSnapshot(next);
  const ignored = new Set(ctx.ignoredFields ?? []);
  const volatile = new Set(ctx.volatileFields ?? []);
  const hosts = new Set([...ctx.siteHosts].map(strip));
  const out: Finding[] = [];
  const push = (field: SeoField, f: Omit<Finding, 'subject' | 'transient'>) => {
    if (ignored.has(field)) return;
    out.push({
      ...f,
      subject: field,
      transient: false,
      flags: { ...f.flags, ...(volatile.has(field) ? { volatile: true } : {}) },
    });
  };

  for (const [field, code] of [
    ['title', 'SEO.TITLE'],
    ['description', 'SEO.DESC'],
  ] as const) {
    const a = prev[field];
    const b = nextSnap[field];
    if (a === b) continue;
    const caseOnly = a !== null && b !== null && a !== b && a.toLowerCase() === b.toLowerCase();
    push(field, {
      code: caseOnly ? 'SEO.CASE_ONLY' : code,
      detail: { field, before: clip(a), after: clip(b) },
    });
  }
  if (prev.canonical !== nextSnap.canonical) {
    let offDomain = false;
    if (nextSnap.canonical) {
      try {
        offDomain = !hosts.has(strip(new URL(nextSnap.canonical).hostname));
      } catch {
        offDomain = false;
      }
    }
    push('canonical', {
      code: 'SEO.CANONICAL',
      flags: { offDomain },
      detail: {
        field: 'canonical',
        before: prev.canonical,
        after: nextSnap.canonical,
        multiple: next.multipleCanonicals,
      },
    });
  }
  const pr = prev.robots.join(',');
  const nr = nextSnap.robots.join(',');
  if (pr !== nr) {
    push('robots', {
      code: 'SEO.ROBOTS',
      flags: { noindex: nextSnap.robots.includes('noindex') && !prev.robots.includes('noindex') },
      detail: { field: 'robots', before: prev.robots, after: nextSnap.robots },
    });
  }
  return out;
}

/** Values over 2 KB are truncated for display; the hash covers the full value. */
const clip = (s: string | null) => (s !== null && s.length > 2048 ? s.slice(0, 2048) : s);

/** A field is volatile when it changed in at least `minChanges` of the last `window` snapshots (newest first). */
export function volatileFields(history: SeoSnapshot[], window = 5, minChanges = 3): SeoField[] {
  const h = history.slice(0, window);
  const out: SeoField[] = [];
  for (const f of ['title', 'description', 'canonical', 'robots'] as const) {
    let changes = 0;
    for (let i = 0; i + 1 < h.length; i++) {
      const a = f === 'robots' ? h[i]!.robots.join(',') : h[i]![f];
      const b = f === 'robots' ? h[i + 1]!.robots.join(',') : h[i + 1]![f];
      if (a !== b) changes++;
    }
    if (changes >= minChanges) out.push(f);
  }
  return out;
}
