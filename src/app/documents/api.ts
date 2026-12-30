import type { EditorSnapshot, ImageUploadResult } from '@/editor';

/** Browser side of the document routes. Failures reject with a message for the user. */
async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new Error('The application is not running. Start it again, then retry.');
  }
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The server answered with an error (${response.status}).`);
  return body;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function createDocument(title: string, snapshot: EditorSnapshot): Promise<string> {
  return (await send<{ id: string }>('/api/documents', json('POST', { title, snapshot }))).id;
}

export async function saveDocument(id: string, body: { snapshot: EditorSnapshot; revision: number; tab: string }): Promise<number> {
  return (await send<{ revision: number }>(`/api/documents/${id}`, json('PUT', body))).revision;
}

export const renameDocument = (id: string, title: string) => send(`/api/documents/${id}`, json('PATCH', { title }));
export const setDeleted = (id: string, deleted: boolean) => send(`/api/documents/${id}`, json('PATCH', { deleted }));
export const destroyDocument = (id: string) => send(`/api/documents/${id}`, { method: 'DELETE' });
export async function saveVersion(id: string, name: string, snapshot: EditorSnapshot): Promise<string> {
  return (await send<{ id: string }>(`/api/documents/${id}/versions`, json('POST', { name, snapshot }))).id;
}
export const saveVersionCopy = (id: string, version: string, file: Blob) =>
  send(`/api/documents/${id}/versions/${version}/copy`, { method: 'PUT', body: file });
export const restoreVersion = (id: string, version: string) =>
  send(`/api/documents/${id}/versions/${version}`, { method: 'POST' });

export async function uploadImage(file: File): Promise<ImageUploadResult> {
  const { src } = await send<{ src: string }>('/api/images', { method: 'POST', body: file });
  return { src, alt: '' };
}

export const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : 'Something went wrong.');
