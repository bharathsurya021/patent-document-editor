import { notFound, readJson, RequestError, respond, snapshotFrom, titleFrom } from '@/server/documents/http';
import { documentStore, isId } from '@/server/documents/store';

type Context = RouteContext<'/api/documents/[id]'>;

/** Saves the text. */
export function PUT(request: Request, { params }: Context) {
  return respond(async () => {
    const { id } = await params;
    const { snapshot, revision, tab } = await readJson(request);
    if (typeof revision !== 'number' || !isId(tab)) throw new RequestError(400, 'The request is not valid.');
    const result = await documentStore().save(id, snapshotFrom(snapshot), revision, tab);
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
    const { id } = await params;
    const { title, deleted } = await readJson(request);
    const change = {
      ...(title !== undefined && { title: titleFrom(title) }),
      ...(typeof deleted === 'boolean' && { deleted }),
    };
    if (!(await documentStore().update(id, change))) throw notFound();
    return {};
  });
}

/** Deletes for good. */
export function DELETE(_request: Request, { params }: Context) {
  return respond(async () => {
    if (!(await documentStore().destroy((await params).id))) throw notFound();
    return {};
  });
}
