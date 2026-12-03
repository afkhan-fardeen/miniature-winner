/** Exponential backoff with full jitter: random(0, min(cap, base * 2^attempt)) (06-reliability.md). */
export function backoffDelaySeconds(
  attempt: number,
  base = 15,
  cap = 600,
  rand: () => number = Math.random,
): number {
  return Math.floor(rand() * Math.min(cap, base * 2 ** Math.max(0, attempt)));
}
