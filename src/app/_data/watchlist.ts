/** Home page, a few collections, then the first products: a sensible "must stay live" starting set. */
export function suggestWatchlist<T extends { resourceId: string; path: string; type: string }>(
  candidates: T[],
  limit: number,
): string[] {
  const home = candidates.filter((c) => c.path === '/');
  const rest = (t: string) => candidates.filter((c) => c.type === t && c.path !== '/');
  return [...home, ...rest('collection').slice(0, 5), ...rest('product'), ...rest('page')]
    .slice(0, Math.min(limit, 20))
    .map((c) => c.resourceId);
}
