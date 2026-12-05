import { ISSUE_TYPE_FOR, type ConditionCode, type Finding, type ResourceFacts } from './types';
import type { IssueType } from '@/lib/db/types';

/** Strip query and fragment, keep path; used for subject keys. */
export function subjectPath(urlOrPath: string): string {
  try {
    const u = new URL(urlOrPath, 'https://x.invalid');
    return u.pathname || '/';
  } catch {
    return urlOrPath.split(/[?#]/)[0] || '/';
  }
}

/** Dedupe fingerprint (ISS-02): `site_id` is the other half of the unique key. `condition|subject`. */
export function fingerprint(f: Pick<Finding, 'code' | 'subject'>): string {
  return `${f.code}|${f.subject}`;
}

/** Subject for the resource a finding belongs to; image findings append the image path. */
export function resourceSubject(res: Pick<ResourceFacts, 'path'>, imagePath?: string): string {
  return imagePath ? `${res.path}#${subjectPath(imagePath)}` : res.path;
}

export function issueTypeFor(code: ConditionCode): IssueType {
  if (code === 'RDR.LOOP') return 'redirect_loop';
  return ISSUE_TYPE_FOR[code.split('.')[0]!]!;
}

const TITLES: Record<ConditionCode, string> = {
  'URL.404': 'Page returns 404 or 410',
  'URL.5XX': 'Page returns a server error',
  'URL.TIMEOUT': 'Page is unreachable or times out',
  'URL.LOOP': 'Page redirects in a loop',
  'URL.CHAIN': 'Page has too many redirects',
  'URL.SOFT_404': 'Page looks like a soft 404',
  'IMG.MISSING': 'Image is missing or broken',
  'IMG.NONE': 'Product has no images',
  'PRS.GONE': 'Page disappeared from the store',
  'PRS.SITEMAP_ONLY_MISSING': 'Page left the sitemap but is still live',
  'PRS.SITEMAP_ANOMALY': 'Sitemap changed unexpectedly',
  'RDR.DEST_404': 'Redirect lands on a missing page',
  'RDR.LOOP': 'Redirect loop',
  'RDR.CHAIN': 'Redirect chain is long',
  'RDR.DEST_CHANGED': 'Redirect destination changed',
  'RDR.IRRELEVANT': 'Redirect destination looks irrelevant',
  'SEO.TITLE': 'Page title changed',
  'SEO.DESC': 'Meta description changed',
  'SEO.CANONICAL': 'Canonical URL changed',
  'SEO.ROBOTS': 'Robots directives changed',
  'SEO.CASE_ONLY': 'Metadata capitalisation changed',
  'SITE.LOCKED': 'Storefront is password protected',
  'SITE.UNREACHABLE': 'Storefront is unreachable',
};

export function issueTitle(f: Finding): string {
  return (f.subject === '*' ? TITLES[f.code] : `${TITLES[f.code]}: ${f.subject}`).slice(0, 300);
}
