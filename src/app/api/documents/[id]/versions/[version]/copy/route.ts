import { isWordFile, keepCopy } from '@/server/documents/copies';
import { notFound, readBytes, RequestError, respond, signedInUserId } from '@/server/documents/http';
import { documentStore } from '@/server/documents/store';

/** Stores the Word file in the request as the copy of a named version. The browser makes it. */
export function PUT(request: Request, { params }: RouteContext<'/api/documents/[id]/versions/[version]/copy'>) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    const { id, version } = await params;
    const found = (await documentStore(userId).versions(id)).find((one) => one.id === version && one.kind === 'named');
    if (!found) throw notFound();
    const bytes = await readBytes(request);
    if (!isWordFile(bytes)) throw new RequestError(415, 'This is not a Word file.');
    await keepCopy(userId, id, found, bytes);
    return {};
  });
}
