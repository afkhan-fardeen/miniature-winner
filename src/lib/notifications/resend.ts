/**
 * Resend transport behind the Mailer interface. POST https://api.resend.com/emails with an `Idempotency-Key`
 * header (Resend: key up to 256 chars, replays within 24 h return the original response (verify retention window)).
 * Default limit 10 req/s per team; the drainer throttles to 5/s. The Batch API is not used: it takes one
 * idempotency key per call, which would make partial retries ambiguous (see notes).
 */
import type { EmailMessage, Mailer, SendResult } from './types';

export interface ResendMailerOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export class ResendMailer implements Mailer {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  constructor(private readonly opts: ResendMailerOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.baseUrl = opts.baseUrl ?? 'https://api.resend.com';
  }

  async send(m: EmailMessage): Promise<SendResult> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/emails`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.opts.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': m.idempotencyKey,
        },
        body: JSON.stringify({
          from: m.from,
          to: [m.to],
          subject: m.subject,
          html: m.html,
          text: m.text,
          ...(m.replyTo ? { reply_to: m.replyTo } : {}),
          ...(m.headers && Object.keys(m.headers).length ? { headers: m.headers } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      return {
        ok: false,
        retryable: true,
        status: 0,
        error: e instanceof Error ? e.name : 'network_error',
      };
    }
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      return body.id
        ? { ok: true, id: body.id }
        : { ok: false, retryable: true, status: res.status, error: 'missing_id' };
    }
    const retryAfter = Number(res.headers.get('retry-after'));
    const body = (await res.json().catch(() => ({}))) as { name?: string; message?: string };
    // 429, 5xx and 409 (concurrent idempotent request, verify) are retryable; other 4xx are permanent.
    const retryable = res.status === 429 || res.status >= 500 || res.status === 409;
    return {
      ok: false,
      retryable,
      status: res.status,
      error: String(body.name ?? body.message ?? 'resend_error').slice(0, 200),
      ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterMs: retryAfter * 1000 } : {}),
    };
  }
}
