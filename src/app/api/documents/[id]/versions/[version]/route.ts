import { notFound, respond, signedInUserId } from '@/server/documents/http';
import { documentStore } from '@/server/documents/store';

/** Restores the version. */
export function POST(request: Request, { params }: RouteContext<'/api/documents/[id]/versions/[version]'>) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    const { id, version } = await params;
    if (!(await documentStore(userId).restore(id, version))) throw notFound();
    return {};
  });
}
