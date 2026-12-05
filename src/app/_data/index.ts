/** Service container for server components and actions. Fixture mode is explicit; otherwise Supabase. */
import { isFixtureMode } from '@/lib/auth/mode';
import { requireSession, type AppSession } from '@/lib/auth/session';
import {
  createFixtureRepository,
  createFixtureScanService,
  createFixtureVerification,
  fixtureCheckout,
  fixtureTestEmail,
} from './fixtures';
import {
  createVerificationService,
  type CheckoutLinks,
  type ScanService,
  type TestEmailSender,
  type VerificationService,
} from './ports';
import { createSupabaseRepository } from './supabase-repo';
import {
  createFixtureMemberService,
  createSupabaseMemberService,
  type MemberService,
} from './members';
import {
  HttpPolarClient,
  openCustomerPortal,
  productMapFromEnv,
  startCheckout,
} from '@/lib/billing';
import type { Repository } from './types';
import { createSlidingWindowLimiter } from '@/lib/auth/throttle';
import { createTestEmailSender, ResendMailer } from '@/lib/notifications';
import { createEngineScanService, fromPool } from '@/lib/engine';
import { getEnginePool } from '@/lib/db';

export interface Services {
  session: AppSession;
  repo: Repository;
  scans: ScanService;
  verification: VerificationService;
  checkout: CheckoutLinks;
  testEmail: TestEmailSender;
  members: MemberService;
}

/** Default scan service until the engine's trigger is injected: starting a scan is reported as not started. */
const unwiredScans: ScanService = {
  async startFirstScan() {
    return { started: false };
  },
  async getProgress() {
    return {
      state: 'not_started',
      elapsedSeconds: 0,
      stages: [],
      slow: false,
      issuesFound: 0,
    };
  },
  async runScanNow() {
    return { started: false };
  },
};

/** Engine-backed scan triggers. Without DATABASE_URL_ENGINE (previews, local) the unwired no-op is used. */
function engineScans(repo: Repository): ScanService {
  if (!process.env.DATABASE_URL_ENGINE) return unwiredScans;
  return createEngineScanService(fromPool(getEnginePool()), {
    canAccess: async (siteId) => (await repo.getSite(siteId)) !== null,
  });
}

const unwiredCheckout: CheckoutLinks = {
  async checkoutUrl() {
    return null;
  },
  async portalUrl() {
    return null;
  },
};

/** Resend-backed test sender, 3 per address per hour; without RESEND_API_KEY it fails closed. */
const testEmailLimiter = createSlidingWindowLimiter(3, 3_600_000);
function resendTestEmail(): TestEmailSender {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return unwiredTestEmail;
  return createTestEmailSender({
    mailer: new ResendMailer({ apiKey }),
    allow: (k) => testEmailLimiter.hit(k),
  });
}

const unwiredTestEmail: TestEmailSender = {
  async sendTest() {
    return { ok: false, reason: 'rate_limited' };
  },
};

let override: Partial<Pick<Services, 'scans' | 'checkout' | 'testEmail'>> = {};
/** Composition hook: the engine, billing and notification modules register their implementations here. */
export function registerPorts(p: typeof override): void {
  override = { ...override, ...p };
}

/** Polar-backed links. Fails closed: no token (or no product for the plan) means no link. Owner-only (enforced in lib). */
function polarCheckout(session: AppSession, repo: Repository): CheckoutLinks {
  const accessToken = process.env.POLAR_ACCESS_TOKEN;
  if (!accessToken) return unwiredCheckout;
  const polar = new HttpPolarClient({
    accessToken,
    sandbox: process.env.POLAR_SERVER === 'sandbox' || process.env.NODE_ENV !== 'production',
  });
  const actor = async (orgId: string) => {
    const org = await repo.getOrg();
    return { userId: session.userId, role: org.role, orgId: org.id === orgId ? orgId : '' };
  };
  return {
    async checkoutUrl(plan, orgId) {
      try {
        const r = await startCheckout(
          { polar, products: productMapFromEnv() },
          { actor: await actor(orgId), orgId, plan, email: session.email },
        );
        return r.url;
      } catch {
        return null;
      }
    },
    async portalUrl(orgId) {
      try {
        return (await openCustomerPortal({ polar }, { actor: await actor(orgId), orgId })).url;
      } catch {
        return null;
      }
    },
  };
}

export async function getServices(next?: string): Promise<Services> {
  const session = await requireSession(next);
  if (isFixtureMode()) {
    return {
      session,
      repo: createFixtureRepository(session.email),
      scans: override.scans ?? createFixtureScanService(session.email),
      verification: createFixtureVerification(session.email),
      checkout: override.checkout ?? fixtureCheckout,
      testEmail: override.testEmail ?? fixtureTestEmail,
      members: createFixtureMemberService(session.email),
    };
  }
  const repo = createSupabaseRepository(session.accessToken ?? '', session.email);
  return {
    session,
    repo,
    scans: override.scans ?? engineScans(repo),
    verification: createVerificationService(),
    checkout: override.checkout ?? polarCheckout(session, repo),
    testEmail: override.testEmail ?? resendTestEmail(),
    members: createSupabaseMemberService(session.accessToken ?? '', session, () => repo.getOrg()),
  };
}

export * from './types';
export * from './members';
