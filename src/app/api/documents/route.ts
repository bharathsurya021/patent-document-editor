import { readJson, respond, signedInUserId, snapshotFrom, titleFrom } from '@/server/documents/http';
import { documentStore } from '@/server/documents/store';

export function POST(request: Request) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    const body = await readJson(request);
    const { id } = await documentStore(userId).create(titleFrom(body.title), snapshotFrom(body.snapshot));
    return { id };
  });
}
