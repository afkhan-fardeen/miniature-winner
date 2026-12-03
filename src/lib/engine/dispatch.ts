/**
 * Worker fan-out: the tick calls our own worker route W times so each runs in its own function invocation.
 * This is the one raw fetch outside the SSRF-safe fetcher: the target is our own deployment, never a merchant URL.
 */
export async function postWorkers(
  origin: string,
  token: string,
  count: number,
  extraHeaders: Record<string, string> = {},
): Promise<void> {
  const url = new URL('/api/internal/worker', origin);
  await Promise.allSettled(
    Array.from({ length: count }, () =>
      // eslint-disable-next-line no-restricted-syntax -- internal self-call, not an outbound request to a monitored host
      fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, ...extraHeaders },
        cache: 'no-store',
      }),
    ),
  );
}
