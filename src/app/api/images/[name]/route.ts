import { IMAGE_TYPES } from '@/server/documents/imageType';
import { respond, RequestError } from '@/server/documents/http';
import { documentStore } from '@/server/documents/store';

export function GET(_request: Request, { params }: RouteContext<'/api/images/[name]'>) {
  return respond(async () => {
    const { name } = await params;
    const bytes = await documentStore().readImage(name);
    if (!bytes) throw new RequestError(404, 'This picture no longer exists.');
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': IMAGE_TYPES[name.split('.')[1]],
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        // An SVG opened on its own must not run scripts with access to the documents.
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  });
}
