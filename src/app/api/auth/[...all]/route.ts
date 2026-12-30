import { auth } from '@/server/auth/auth';

/** What the application uses. Better Auth has many more endpoints; add one here together with its page. */
const ENDPOINTS = ['sign-up/email', 'sign-in/email', 'sign-out'];
const MAX_BODY_BYTES = 10_000;

export async function POST(request: Request, { params }: RouteContext<'/api/auth/[...all]'>) {
  const { all } = await params;
  if (!ENDPOINTS.includes(all.join('/'))) return Response.json({ message: 'Not found.' }, { status: 404 });
  // Anyone may call this, so a large or unmeasured body is not read at all.
  const length = request.headers.get('content-length');
  if (length === null || Number(length) > MAX_BODY_BYTES) {
    return Response.json({ message: 'The request is too large.' }, { status: 413 });
  }
  return auth().handler(request);
}
