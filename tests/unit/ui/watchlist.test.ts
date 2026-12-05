import { describe, expect, it } from 'vitest';
import { suggestWatchlist } from '@/app/_data/watchlist';

describe('watchlist suggestion', () => {
  it('PRS-19 suggests the home page, a few collections, then products, within the cap', () => {
    const c = [
      ...Array.from({ length: 30 }, (_, i) => ({
        resourceId: `p${i}`,
        path: `/products/${i}`,
        type: 'product',
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        resourceId: `c${i}`,
        path: `/collections/${i}`,
        type: 'collection',
      })),
      { resourceId: 'h', path: '/', type: 'page' },
    ];
    const s = suggestWatchlist(c, 100);
    expect(s[0]).toBe('h');
    expect(s.slice(1, 6)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
    expect(s).toHaveLength(20);
    expect(suggestWatchlist(c, 3)).toHaveLength(3);
  });
});
