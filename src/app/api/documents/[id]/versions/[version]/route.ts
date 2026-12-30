import { notFound, respond } from '@/server/documents/http';
import { documentStore } from '@/server/documents/store';

/** Restores the version. */
export function POST(_request: Request, { params }: RouteContext<'/api/documents/[id]/versions/[version]'>) {
  return respond(async () => {
    const { id, version } = await params;
    if (!(await documentStore().restore(id, version))) throw notFound();
    return {};
  });
}
