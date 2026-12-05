/** "Send test email" for notification settings: one plain message to the signed-in user's own address, rate limited. */
import { randomUUID } from 'node:crypto';
import { brand } from '@/config/brand';
import { DEFAULT_DRAIN_CONFIG, type Mailer } from './types';

const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export interface TestEmailSender {
  sendTest(
    to: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'invalid_address' | 'rate_limited' }>;
}

export function createTestEmailSender(opts: {
  mailer: Mailer;
  /** Returns true when the attempt is allowed and records it (keyed by recipient). */
  allow(key: string): boolean;
  from?: string;
}): TestEmailSender {
  return {
    async sendTest(to) {
      const addr = to.trim().toLowerCase();
      if (!ADDRESS.test(addr) || addr.length > 254) return { ok: false, reason: 'invalid_address' };
      if (!opts.allow(addr)) return { ok: false, reason: 'rate_limited' };
      const res = await opts.mailer.send({
        from: opts.from ?? DEFAULT_DRAIN_CONFIG.fromAlerts,
        to: addr,
        replyTo: DEFAULT_DRAIN_CONFIG.replyTo,
        subject: `${brand.productName} test email`,
        text: `This is a test email from ${brand.productName}. Your alert emails will arrive at this address.`,
        html: `<p>This is a test email from ${brand.productName}. Your alert emails will arrive at this address.</p>`,
        idempotencyKey: `test:${randomUUID()}`,
      });
      // Provider errors are reported like a limit: the UI shows one "couldn't send right now" message.
      return res.ok ? { ok: true } : { ok: false, reason: 'rate_limited' };
    },
  };
}
