import { NextResponse, type NextRequest } from 'next/server';
import { isLocalRequest } from './server/local';

/** Guards every page and route, see `isLocalRequest`. */
export function proxy(request: NextRequest) {
  if (isLocalRequest(request)) return NextResponse.next();
  return NextResponse.json({ error: 'This application only answers to the computer it runs on.' }, { status: 403 });
}
