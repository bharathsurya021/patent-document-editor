import { readBytes, RequestError, respond } from '@/server/documents/http';
import { imageType } from '@/server/documents/imageType';
import { documentStore } from '@/server/documents/store';

export function POST(request: Request) {
  return respond(async () => {
    const bytes = await readBytes(request);
    const type = imageType(bytes);
    if (!type) throw new RequestError(415, 'This picture format is not supported.');
    return { src: `/api/images/${await documentStore().addImage(bytes, type)}` };
  });
}
