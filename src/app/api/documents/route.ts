import { readJson, respond, snapshotFrom, titleFrom } from '@/server/documents/http';
import { documentStore } from '@/server/documents/store';

export function POST(request: Request) {
  return respond(async () => {
    const body = await readJson(request);
    const { id } = await documentStore().create(titleFrom(body.title), snapshotFrom(body.snapshot));
    return { id };
  });
}
