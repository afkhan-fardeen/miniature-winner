/** Accepts only same-origin relative paths for post-login redirects (no open redirect). */
export function safeNext(next: string | null | undefined, fallback = '/sites'): string {
  if (!next || typeof next !== 'string') return fallback;
  if (next.length > 512) return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  try {
    const u = new URL(next, 'http://x.invalid');
    if (u.host !== 'x.invalid') return fallback;
  } catch {
    return fallback;
  }
  return next;
}
