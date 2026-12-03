import type { PlanTier, PlanView } from './types';

export const PLANS: Record<PlanTier, PlanView> = {
  starter: {
    tier: 'starter',
    name: 'Starter',
    priceUsd: 19,
    maxSites: 1,
    maxUrls: 500,
    historyDays: 30,
  },
  growth: {
    tier: 'growth',
    name: 'Growth',
    priceUsd: 39,
    maxSites: 3,
    maxUrls: 5000,
    historyDays: 90,
  },
  scale: {
    tier: 'scale',
    name: 'Scale',
    priceUsd: 79,
    maxSites: 10,
    maxUrls: 25000,
    historyDays: 365,
  },
};
