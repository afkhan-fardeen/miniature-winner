/** Test doubles for Resend. Scriptable per call, and records idempotency keys. */
import type { EmailMessage, Mailer, SendResult, SuppressionStore } from './types';

export class FakeMailer implements Mailer {
  readonly sent: EmailMessage[] = [];
  readonly calls: EmailMessage[] = [];
  /** Responses consumed in order by call; when empty, succeeds. */
  script: SendResult[] = [];
  private readonly seenKeys = new Map<string, string>();
  private n = 0;

  async send(m: EmailMessage): Promise<SendResult> {
    this.calls.push(m);
    const scripted = this.script.shift();
    if (scripted) return scripted;
    // Resend semantics: a repeated Idempotency-Key returns the first response without sending again.
    const prior = this.seenKeys.get(m.idempotencyKey);
    if (prior) return { ok: true, id: prior };
    const id = `fake_msg_${++this.n}`;
    this.seenKeys.set(m.idempotencyKey, id);
    this.sent.push(m);
    return { ok: true, id };
  }
}

export class MemorySuppressionStore implements SuppressionStore {
  readonly entries = new Map<string, { reason: string; source: string }>();
  async suppressed(emails: string[]): Promise<Set<string>> {
    return new Set(emails.map((e) => e.toLowerCase()).filter((e) => this.entries.has(e)));
  }
  async add(
    email: string,
    reason: 'bounce' | 'complaint' | 'suppressed',
    source: string,
  ): Promise<void> {
    this.entries.set(email.toLowerCase(), { reason, source });
  }
  async remove(email: string): Promise<void> {
    this.entries.delete(email.toLowerCase());
  }
}
