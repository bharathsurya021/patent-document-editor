import { readBytes, RequestError, respond, signedInUserId } from '@/server/documents/http';
import { imageType } from '@/server/documents/imageType';
import { addPicture } from '@/server/pictures/pictures';

export function POST(request: Request) {
  return respond(async () => {
    const userId = await signedInUserId(request);
    const bytes = await readBytes(request);
    const type = imageType(bytes);
    if (!type) throw new RequestError(415, 'This picture format is not supported.');
    return { src: `/api/images/${await addPicture(userId, bytes, type)}` };
  });
}
