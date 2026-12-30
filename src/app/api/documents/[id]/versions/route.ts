import { notFound, readJson, respond, signedInUserId, snapshotFrom, titleFrom } from '@/server/documents/http';
import { documentStore } from '@/server/documents/store';

/** Keeps the text in the request as a named version. */
export function POST(request: Request, { params }: RouteContext<'/api/documents/[id]/versions'>) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    const { id } = await params;
    const { name, snapshot } = await readJson(request);
    const versionName = titleFrom(name, 'A version needs a name.');
    const version = await documentStore(userId).addVersion(id, versionName, snapshotFrom(snapshot));
    if (!version) throw notFound();
    return { id: version };
  });
}
