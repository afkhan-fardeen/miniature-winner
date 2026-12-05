/**
 * Email templates as plain TS string renderers (no react-email dependency; HTML + text, snapshot-friendly).
 * Rules (08-notifications-billing.md): values come only from documented variables, everything is HTML-escaped,
 * CR/LF stripped from anything used in a header, links built from APP_URL plus validated ids, never captured URLs.
 */
import { brand } from '@/config/brand';
import { emailLogo, emailTokens } from '@/ui/brand/email-tokens';

export const APP_URL = brand.appUrl;

export type TemplateName =
  | 'critical_issue'
  | 'warning_digest_burst'
  | 'issue_reappeared'
  | 'scan_failing'
  | 'verification_lapsing'
  | 'daily_summary'
  | 'weekly_summary'
  | 'limit_reached'
  | 'payment_failed'
  | 'access_restricted'
  | 'invite'
  | 'welcome';

export const TEMPLATE_NAMES: readonly TemplateName[] = [
  'critical_issue',
  'warning_digest_burst',
  'issue_reappeared',
  'scan_failing',
  'verification_lapsing',
  'daily_summary',
  'weekly_summary',
  'limit_reached',
  'payment_failed',
  'access_restricted',
  'invite',
  'welcome',
];

export type TemplateVars = Record<string, unknown>;

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  /** Extra headers (List-Unsubscribe for digests). */
  headers: Record<string, string>;
  sender: 'alerts' | 'digest' | 'account';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Single-line, control-character-free text for headers and subjects. */
export function headerSafe(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
}

function plain(s: string): string {
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

function trunc(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

function host(v: unknown): string {
  // hostnames only: letters, digits, dot, dash, colon (port); anything else is dropped
  return (
    str(v, 'your site')
      .replace(/[^A-Za-z0-9.\-:]/g, '')
      .slice(0, 253) || 'your site'
  );
}

function path(v: unknown): string {
  return trunc(headerSafe(str(v, '/')), 200);
}

/** Deep link built from the app origin and a validated issue id. */
export function issueLink(v: TemplateVars): string {
  const id = str(v.issue_id);
  return UUID.test(id) ? `${APP_URL}/issues/${id}` : `${APP_URL}/issues`;
}
export function preferencesLink(): string {
  return `${APP_URL}/settings/notifications`;
}
export function billingLink(): string {
  return `${APP_URL}/settings/billing`;
}
function siteLink(v: TemplateVars): string {
  const id = str(v.site_id);
  return UUID.test(id) ? `${APP_URL}/sites/${id}` : `${APP_URL}/sites`;
}

interface Block {
  heading: string;
  lines: string[];
  cta?: { label: string; url: string };
  footer?: 'alert' | 'digest' | 'account';
}

function layout(b: Block): { html: string; text: string } {
  const lines = b.lines.map((l) => plain(l));
  const foot = b.footer === 'account' ? '' : `Manage alert preferences: ${preferencesLink()}`;
  const t = emailTokens.light;
  const font = emailTokens.font.text;
  const logoUrl = `${brand.marketingUrl}${emailLogo.pngPath}`;
  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>` +
    `<body style="margin:0;padding:0;background:${t.bg};font-family:${font};color:${t.ink}">` +
    `<div style="max-width:${emailTokens.width}px;margin:0 auto;padding:24px 16px">` +
    `<p style="margin:0 0 16px"><a href="${escapeHtml(brand.marketingUrl)}" style="text-decoration:none"><img src="${escapeHtml(logoUrl)}" width="${emailLogo.width}" height="${emailLogo.height}" alt="${escapeHtml(emailLogo.alt)}" style="display:block;border:0"></a></p>` +
    `<div style="background:${t.surface};border:1px solid ${t.line};border-radius:${emailTokens.radius.lg}px;padding:24px">` +
    `<h1 style="font-size:22px;line-height:28px;font-weight:400;letter-spacing:-0.2px;margin:0 0 12px;color:${t.ink}">${escapeHtml(plain(b.heading))}</h1>` +
    lines
      .map(
        (l) =>
          `<p style="margin:8px 0;font-size:15px;line-height:22px;color:${t.ink2}">${escapeHtml(l)}</p>`,
      )
      .join('') +
    (b.cta
      ? `<p style="margin:20px 0 0"><a href="${escapeHtml(b.cta.url)}" style="display:inline-block;padding:12px 18px;background:${t.primary};color:${t.onPrimary};text-decoration:none;border-radius:${emailTokens.radius.lg}px;font-size:14px;font-weight:500">${escapeHtml(b.cta.label)}</a></p>`
      : '') +
    `</div>` +
    `<p style="margin:16px 4px 0;color:${t.muted};font-size:12px;line-height:18px">${escapeHtml(brand.productName)}, a ${escapeHtml(brand.companyName)} product.` +
    (foot
      ? ` <a href="${escapeHtml(preferencesLink())}" style="color:${t.muted}">Manage alert preferences</a>`
      : '') +
    `</p></div></body></html>`;
  const text = [
    plain(b.heading),
    '',
    ...lines,
    ...(b.cta ? ['', `${b.cta.label}: ${b.cta.url}`] : []),
    ...(foot ? ['', foot] : []),
    '',
    `${brand.productName}, a ${brand.companyName} product.`,
  ].join('\n');
  return { html, text };
}

interface IssueItem {
  title: string;
  severity: string;
  url_path: string;
}
function issueItems(v: TemplateVars): IssueItem[] {
  const raw = Array.isArray(v.issues) ? v.issues : [];
  return raw.slice(0, 5).map((i) => {
    const o = (typeof i === 'object' && i !== null ? i : {}) as Record<string, unknown>;
    return {
      title: trunc(headerSafe(str(o.title, 'Issue')), 60),
      severity: str(o.severity, 'warning').replace(/[^a-z]/gi, ''),
      url_path: path(o.url_path),
    };
  });
}

const DIGEST_HEADERS = {
  'List-Unsubscribe': `<${preferencesLink()}>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
};

export function renderEmail(template: TemplateName, v: TemplateVars): RenderedEmail {
  const h = host(v.site_host);
  const title = trunc(headerSafe(str(v.issue_title, 'Issue')), 60);
  switch (template) {
    case 'critical_issue':
    case 'issue_reappeared': {
      const re = template === 'issue_reappeared';
      const lines = [
        `Site: ${h}`,
        `Issue: ${title}`,
        `URL path: ${path(v.url_path)}`,
        `First detected: ${headerSafe(str(v.first_detected, 'unknown'))}`,
        ...(v.status_code !== undefined ? [`Status code: ${str(v.status_code)}`] : []),
        ...(re && v.previous_resolved_at
          ? [`Previously resolved: ${headerSafe(str(v.previous_resolved_at))}`]
          : []),
      ];
      const { html, text } = layout({
        heading: re ? 'This issue reappeared' : 'Critical issue detected',
        lines,
        cta: { label: 'View issue', url: issueLink(v) },
        footer: 'alert',
      });
      return {
        subject: headerSafe(re ? `Reappeared: ${title} on ${h}` : `[Critical] ${title} on ${h}`),
        html,
        text,
        headers: {},
        sender: 'alerts',
      };
    }
    case 'warning_digest_burst': {
      const items = issueItems(v);
      const n = Number(v.count ?? items.length) || items.length;
      const c = (typeof v.counts === 'object' && v.counts !== null ? v.counts : {}) as Record<
        string,
        unknown
      >;
      const { html, text } = layout({
        heading: `${n} ${n === 1 ? 'issue' : 'issues'} detected on ${h}`,
        lines: [
          `Critical ${str(c.critical, '0')}, warning ${str(c.warning, '0')}, info ${str(c.info, '0')}.`,
          ...items.map((i) => `[${i.severity}] ${i.title} (${i.url_path})`),
        ],
        cta: { label: 'Open dashboard', url: siteLink(v) },
        footer: 'alert',
      });
      return {
        subject: headerSafe(`${n} ${n === 1 ? 'issue' : 'issues'} detected on ${h}`),
        html,
        text,
        headers: {},
        sender: 'alerts',
      };
    }
    case 'scan_failing': {
      const { html, text } = layout({
        heading: `We can't reach ${h}`,
        lines: [
          `Last error: ${headerSafe(str(v.last_error, 'unknown'))}`,
          `Consecutive failed scans: ${str(v.consecutive_failures, '3')}`,
          `Check that the storefront is online, not password protected, and not blocking ${brand.botName}/1.0.`,
        ],
        cta: { label: 'Open site', url: siteLink(v) },
        footer: 'alert',
      });
      return {
        subject: headerSafe(`We can't reach ${h}`),
        html,
        text,
        headers: {},
        sender: 'alerts',
      };
    }
    case 'verification_lapsing': {
      const { html, text } = layout({
        heading: `Verify ${h} to keep monitoring`,
        lines: [
          `Days left: ${str(v.days_left, '0')}`,
          `Method: ${headerSafe(str(v.method, 'DNS TXT or meta tag'))}`,
          'Monitoring pauses if the ownership proof is not found.',
        ],
        cta: { label: 'Verify site', url: siteLink(v) },
        footer: 'alert',
      });
      return {
        subject: headerSafe(`Verify ${h} to keep monitoring`),
        html,
        text,
        headers: {},
        sender: 'alerts',
      };
    }
    case 'daily_summary':
    case 'weekly_summary': {
      const weekly = template === 'weekly_summary';
      const items = issueItems(v);
      const date = headerSafe(str(v.date, ''));
      const { html, text } = layout({
        heading: `${h}: ${weekly ? 'weekly' : 'daily'} report`,
        lines: [
          `New issues: ${str(v.new_count, '0')}. Resolved: ${str(v.resolved_count, '0')}. Open critical: ${str(v.open_critical, '0')}.`,
          ...(v.health_delta !== undefined ? [`Health score change: ${str(v.health_delta)}`] : []),
          ...items.map((i) => `[${i.severity}] ${i.title} (${i.url_path})`),
        ],
        cta: { label: 'Open dashboard', url: siteLink(v) },
        footer: 'digest',
      });
      return {
        subject: headerSafe(
          `${h}: ${weekly ? 'weekly' : 'daily'} report${date ? ', ' + date : ''}`,
        ),
        html,
        text,
        headers: DIGEST_HEADERS,
        sender: 'digest',
      };
    }
    case 'limit_reached': {
      const limit = headerSafe(str(v.limit, 'plan'));
      const { html, text } = layout({
        heading: `You've reached your ${limit} limit`,
        lines: [`Usage: ${str(v.usage, '')}`, `Plan: ${headerSafe(str(v.plan, ''))}`],
        cta: { label: 'Upgrade plan', url: billingLink() },
        footer: 'account',
      });
      return {
        subject: headerSafe(`You've reached your ${limit} limit`),
        html,
        text,
        headers: {},
        sender: 'account',
      };
    }
    case 'payment_failed':
    case 'access_restricted': {
      const failed = template === 'payment_failed';
      const { html, text } = layout({
        heading: failed
          ? `Payment failed for ${brand.productName}`
          : `${brand.productName} access restricted`,
        lines: [
          failed
            ? `Monitoring continues until ${headerSafe(str(v.grace_end, 'the end of the grace period'))}.`
            : 'Monitoring is paused. Your data stays available for 60 days.',
          'Update your payment method from the billing portal.',
        ],
        cta: { label: 'Open billing', url: billingLink() },
        footer: 'account',
      });
      return {
        subject: failed
          ? `Payment failed for ${brand.productName}`
          : `${brand.productName} access restricted`,
        html,
        text,
        headers: {},
        sender: 'account',
      };
    }
    case 'invite': {
      const org = trunc(headerSafe(str(v.org_name, 'an organisation')), 80);
      const { html, text } = layout({
        heading: `You're invited to ${org}`,
        lines: [
          `${trunc(headerSafe(str(v.inviter_name, 'A teammate')), 80)} invited you.`,
          `Expires: ${headerSafe(str(v.expires, ''))}`,
        ],
        cta: {
          label: 'Accept invitation',
          url: /^[0-9a-f]{64}$/.test(str(v.token, ''))
            ? `${APP_URL}/invite?token=${str(v.token, '')}`
            : `${APP_URL}/invite`,
        },
        footer: 'account',
      });
      return {
        subject: headerSafe(`You're invited to ${org}`),
        html,
        text,
        headers: {},
        sender: 'account',
      };
    }
    case 'welcome': {
      const { html, text } = layout({
        heading: `Welcome to ${brand.productName}`,
        lines: ['Your first scan is complete.'],
        cta: { label: 'Open dashboard', url: APP_URL },
        footer: 'account',
      });
      return {
        subject: `Welcome to ${brand.productName}`,
        html,
        text,
        headers: {},
        sender: 'account',
      };
    }
  }
}
