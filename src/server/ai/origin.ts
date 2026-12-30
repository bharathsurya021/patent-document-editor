/**
 * CSRF guard. Browsers send `Origin` on every POST and pages cannot forge it, so
 * a request without one is not from a browser and is left to `authorize`.
 */
export function isAllowedOrigin(request: Request, allowedOrigins: readonly string[] = []): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return request.headers.get('sec-fetch-site') !== 'cross-site';
  if (allowedOrigins.includes(origin)) return true;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false; // Includes the opaque origin "null".
  }
  // A cross-site page cannot set X-Forwarded-Host without a CORS preflight, which these routes never grant.
  const forwarded = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = request.headers.get('host') ?? new URL(request.url).host;
  return [forwarded, host].some((candidate) => candidate?.toLowerCase() === originHost);
}
