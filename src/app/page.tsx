import { requireUser } from '@/server/auth/session';
import { documentStore } from '@/server/documents/store';
import { AccountMenu } from './AccountMenu';
import { DocumentList } from './documents/DocumentList';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const user = await requireUser();
  const documents = await documentStore(user.id).list();
  return (
    <DocumentList
      // Another account in the same tab starts with a fresh list.
      key={user.id}
      account={<AccountMenu user={{ name: user.name, email: user.email }} />}
      documents={documents.filter(({ deletedAt }) => !deletedAt)}
      deleted={documents.filter(({ deletedAt }) => deletedAt)}
    />
  );
}
