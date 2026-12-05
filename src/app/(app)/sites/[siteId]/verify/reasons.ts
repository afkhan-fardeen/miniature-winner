/**
 * Verification failure reasons to plain, actionable copy. The reason is the machine-readable code the
 * verification service returns: txt_absent, meta_absent, dns_unavailable, redirect_external, locked,
 * status_NNN, timeout, blocked. Unknown codes fall back to a generic message that still names the next step.
 */
export type VerifyMethodName = 'dns' | 'meta';

export interface ReasonCopy {
  title: string;
  body: string;
  /** Whether switching to the other method is the likely fix. */
  suggestSwitch: boolean;
}

export function reasonCopy(reason: string | undefined, method: VerifyMethodName): ReasonCopy {
  const other = method === 'dns' ? 'the meta tag' : 'the DNS record';
  switch (reason) {
    case 'txt_absent':
      return {
        title: "We can't see the record yet",
        body: 'DNS changes can take a few minutes, sometimes up to an hour. Check that the name and value match exactly, with no extra spaces or quotes, then check again.',
        suggestSwitch: false,
      };
    case 'meta_absent':
      return {
        title: "We can't see the tag on your homepage",
        body: 'Paste it inside the head of theme.liquid, save, and make sure the theme is published. A cached page can take a minute to update.',
        suggestSwitch: false,
      };
    case 'dns_unavailable':
      return {
        title: 'The DNS lookup timed out',
        body: 'This is on the lookup side, not your record. Try again in a minute.',
        suggestSwitch: false,
      };
    case 'redirect_external':
      return {
        title: 'Your domain redirects somewhere else',
        body: `Add ${other} on the exact primary domain Shopify serves, the one the store address ends on after redirects.`,
        suggestSwitch: method === 'meta',
      };
    case 'locked':
      return {
        title: 'Your storefront is password protected',
        body: 'Visitors only see the password page, so we cannot read your homepage tag. Use the DNS record method, or remove the storefront password while you verify.',
        suggestSwitch: method === 'meta',
      };
    case 'timeout':
      return {
        title: 'Your store took too long to answer',
        body: 'Try again in a minute. If it keeps happening, use the DNS record method.',
        suggestSwitch: method === 'meta',
      };
    case 'blocked':
      return {
        title: 'Your store blocked our check',
        body: `A bot filter or firewall stopped us. Try ${other} instead, or allow the KlyrooSentinel user agent.`,
        suggestSwitch: true,
      };
    default: {
      const m = /^status_(\d{3})$/.exec(reason ?? '');
      if (m) {
        const code = Number(m[1]);
        if (code === 401 || code === 403 || code === 429)
          return {
            title: 'Your store blocked our check',
            body: `It answered with ${code}. Try ${other} instead, or allow the KlyrooSentinel user agent.`,
            suggestSwitch: true,
          };
        if (code >= 500)
          return {
            title: 'Your store returned an error',
            body: `It answered with ${code}. Check the store is up, then check again.`,
            suggestSwitch: false,
          };
        return {
          title: `Your homepage answered with ${code}`,
          body: `We need a normal homepage to read the tag. Check the domain opens in a browser, or use ${other}.`,
          suggestSwitch: true,
        };
      }
      return {
        title: "We couldn't complete the check",
        body: `Press Check now to try again, or switch to ${other}.`,
        suggestSwitch: true,
      };
    }
  }
}

export const maskToken = (token: string) => `${token.slice(0, 6)}${'•'.repeat(8)}`;

export function agoText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`;
}

/** Automatic re-checks stop after this many attempts or this long, whichever comes first. */
export const AUTO_MAX_ATTEMPTS = 5;
export const AUTO_MAX_MS = 3 * 60_000;
