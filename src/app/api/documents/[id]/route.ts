import { notFound, readJson, RequestError, respond, signedInUserId, snapshotFrom, titleFrom } from '@/server/documents/http';
import { documentStore, isId } from '@/server/documents/store';

type Context = RouteContext<'/api/documents/[id]'>;

/** Saves the text. */
export function PUT(request: Request, { params }: Context) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    const { id } = await params;
    const { snapshot, revision, tab } = await readJson(request);
    if (typeof revision !== 'number' || !isId(tab)) throw new RequestError(400, 'The request is not valid.');
    const result = await documentStore(userId).save(id, snapshotFrom(snapshot), revision, tab);
    if (result.status === 'missing') throw notFound();
    if (result.status === 'conflict') {
      throw new RequestError(409, 'This document was changed in another tab. Your text is kept in Version history. Reload to continue.');
    }
    return { revision: result.revision };
  });
}

/** Renames, deletes (recoverably) or brings back. */
export function PATCH(request: Request, { params }: Context) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    const { id } = await params;
    const { title, deleted } = await readJson(request);
    const change = {
      ...(title !== undefined && { title: titleFrom(title) }),
      ...(typeof deleted === 'boolean' && { deleted }),
    };
    if (!(await documentStore(userId).update(id, change))) throw notFound();
    return {};
  });
}

/** Deletes for good. */
export function DELETE(request: Request, { params }: Context) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    if (!(await documentStore(userId).destroy((await params).id))) throw notFound();
    return {};
  });
}
