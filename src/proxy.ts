import { NextResponse, type NextRequest } from 'next/server';
import { appUrl, isOwnRequest } from './server/requestOrigin';

/** Guards every page and route, see `isOwnRequest`. Who is signed in is checked by each page and route. */
export function proxy(request: NextRequest) {
  if (isOwnRequest(request, appUrl())) return NextResponse.next();
  return NextResponse.json({ error: `Open the application at ${appUrl()}. Other addresses are refused.` }, { status: 403 });
}
