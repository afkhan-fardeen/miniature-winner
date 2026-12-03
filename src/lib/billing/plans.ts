/** Plan mapping per BRIEF D7. The authoritative limits live in SQL (app.plan_limits); this mirror is for display and tests. */
import type { PlanTier } from '@/lib/db/types';

export const PLAN_LIMITS: Record<
  PlanTier,
  { priceUsd: number; sites: number; urls: number; historyDays: number }
> = {
  starter: { priceUsd: 19, sites: 1, urls: 500, historyDays: 30 },
  growth: { priceUsd: 39, sites: 3, urls: 5_000, historyDays: 90 },
  scale: { priceUsd: 79, sites: 10, urls: 25_000, historyDays: 365 },
};

/** Polar product ids per plan (monthly and annual products may both map to one tier). */
export type ProductMap = Record<PlanTier, string[]>;

export function productMapFromEnv(
  env: Record<string, string | undefined> = process.env,
): ProductMap {
  const list = (v: string | undefined) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  return {
    starter: list(env.POLAR_PRODUCT_STARTER),
    growth: list(env.POLAR_PRODUCT_GROWTH),
    scale: list(env.POLAR_PRODUCT_SCALE),
  };
}

/** Unknown product ids return null: the handler must not grant anything for them. */
export function planForProduct(
  map: ProductMap,
  productId: string | null | undefined,
): PlanTier | null {
  if (!productId) return null;
  for (const plan of Object.keys(map) as PlanTier[]) if (map[plan].includes(productId)) return plan;
  return null;
}

export function productForPlan(map: ProductMap, plan: PlanTier): string | null {
  return map[plan][0] ?? null;
}
