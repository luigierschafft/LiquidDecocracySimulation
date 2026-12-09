// Everything else requires a signed-in user (see middleware.ts).
// /api routes check auth themselves and answer with 401 instead of a redirect.
export const PUBLIC_ROUTES = ['/auth', '/api']
export const ADMIN_ROUTES = ['/admin']

/** Only allow same-site relative redirect targets (blocks //evil.com and absolute URLs). */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback
  return next
}
