import 'server-only';
import type { EditorSnapshot } from '@/editor';
import { currentUser } from '@/server/auth/session';

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_TITLE = 200;

export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new RequestError(404, 'This document no longer exists.');

/** Turns errors into JSON answers. Details of unexpected ones go to the server log only. */
export async function respond(task: () => Promise<Response | object>): Promise<Response> {
  try {
    const result = await task();
    return result instanceof Response ? result : Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status });
    console.error('[documents]', error);
    return Response.json({ error: 'Something went wrong on the server. Try again.' }, { status: 500 });
  }
}

export async function signedInUserId(request: Request): Promise<string> {
  const user = await currentUser(request.headers);
  if (!user) throw new RequestError(401, 'You are signed out. Sign in again in another tab, then try again.');
  return user.id;
}

export async function readBytes(request: Request): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new RequestError(413, 'This is larger than 50 MB.');
  if (Number(request.headers.get('content-length')) > MAX_BYTES) throw tooLarge();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw tooLarge();
  return bytes;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const bytes = await readBytes(request);
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // Answered below.
  }
  throw new RequestError(400, 'The request is not valid.');
}

export function titleFrom(value: unknown, missing = 'A document needs a name.'): string {
  // Postgres cannot store U+0000 in text. In a snapshot it is escaped, which is fine.
  const title = typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, MAX_TITLE) : '';
  if (!title) throw new RequestError(400, missing);
  return title;
}

export function snapshotFrom(value: unknown): EditorSnapshot {
  const { doc, suggestions } = (value ?? {}) as Partial<EditorSnapshot>;
  if (doc?.type !== 'doc' || !Array.isArray(suggestions)) throw new RequestError(400, 'The document is not valid.');
  return { doc, suggestions };
}
