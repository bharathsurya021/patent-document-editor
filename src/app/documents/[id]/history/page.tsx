import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireUser } from '@/server/auth/session';
import { documentStore } from '@/server/documents/store';
import { VersionHistory } from './VersionHistory';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Version history' };

export default async function Page({ params, searchParams }: PageProps<'/documents/[id]/history'>) {
  const store = documentStore((await requireUser()).id);
  const [{ id }, { version }] = [await params, await searchParams];
  const stored = await store.read(id);
  if (!stored || stored.deletedAt) notFound();

  const selected = typeof version === 'string' ? version : null;
  const snapshot = selected ? await store.readVersion(id, selected) : stored.snapshot;
  if (!snapshot) notFound();
  return (
    <VersionHistory
      id={id}
      title={stored.title}
      updatedAt={stored.updatedAt}
      versions={await store.versions(id)}
      selected={selected}
      doc={snapshot.doc}
    />
  );
}
