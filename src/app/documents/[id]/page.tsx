import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { requireUser } from '@/server/auth/session';
import { documentStore } from '@/server/documents/store';
import { usesS3 } from '@/server/files/storage';
import { DocumentEditor } from './DocumentEditor';

export const dynamic = 'force-dynamic';

/** Shared by the title and the page, so that the document is loaded once. */
const load = cache(async (id: string) => documentStore((await requireUser()).id).read(id));

export async function generateMetadata({ params }: PageProps<'/documents/[id]'>): Promise<Metadata> {
  const stored = await load((await params).id);
  return { title: stored?.title ?? 'Document' };
}

export default async function Page({ params }: PageProps<'/documents/[id]'>) {
  const stored = await load((await params).id);
  if (!stored || stored.deletedAt) notFound();
  return <DocumentEditor stored={stored} copyVersions={usesS3()} />;
}
