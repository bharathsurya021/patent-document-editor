import { documentStore } from '@/server/documents/store';
import { DocumentList } from './documents/DocumentList';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const { documents, unreadable } = await documentStore().list();
  return (
    <DocumentList
      documents={documents.filter(({ deletedAt }) => !deletedAt)}
      deleted={documents.filter(({ deletedAt }) => deletedAt)}
      unreadable={unreadable}
    />
  );
}
