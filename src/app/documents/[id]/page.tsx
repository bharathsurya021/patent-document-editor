import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { documentStore } from '@/server/documents/store';
import { DocumentEditor } from './DocumentEditor';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps<'/documents/[id]'>): Promise<Metadata> {
  const stored = await documentStore().read((await params).id);
  return { title: stored?.title ?? 'Document' };
}

export default async function Page({ params }: PageProps<'/documents/[id]'>) {
  const stored = await documentStore().read((await params).id);
  if (!stored || stored.deletedAt) notFound();
  return <DocumentEditor stored={stored} />;
}
