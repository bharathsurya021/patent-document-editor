/**
 * There is no sign-in: being on this computer is the permission. The server
 * listens on the loopback address only, and this refuses what a web page
 * elsewhere could still make the user's own browser send.
 */
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

export function isLocalRequest(request: Pick<Request, 'method' | 'headers'>): boolean {
  // A foreign name that resolves to this computer (DNS rebinding) shows here.
  const host = request.headers.get('host') ?? '';
  if (!LOCAL_HOST.test(host)) return false;
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  const origin = request.headers.get('origin');
  return origin === `http://${host}`;
}
