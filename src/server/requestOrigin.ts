/** Where people open the application, e.g. "https://docs.example.com". */
export const appUrl = (): string => process.env.APP_URL || 'http://localhost:3000';

/**
 * Refuses what a web page elsewhere could make a signed-in user's browser
 * send. A foreign name that resolves to this server (DNS rebinding) shows in
 * Host, a foreign page in Origin.
 */
export function isOwnRequest(request: Pick<Request, 'method' | 'headers'>, appUrl: string): boolean {
  const { host, origin } = new URL(appUrl);
  if (request.headers.get('host')?.toLowerCase() !== host) return false;
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  return request.headers.get('origin') === origin;
}
