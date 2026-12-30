/** Canvas helpers. Every function returns null outside a browser. */
import type { RasterImage } from './images';

const MAX_SIDE = 4000;
const VECTOR_MIN_WIDTH = 1600;

export const canRasterise = typeof document !== 'undefined' && typeof HTMLCanvasElement !== 'undefined';

/** Decodes an image and reports its displayed size, or null if the browser cannot decode it. */
export async function decode(bytes: Uint8Array, mimeType: string): Promise<HTMLImageElement | null> {
  if (!canRasterise) return null;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draws a decoded image to PNG. Vector images are drawn large enough to print well. */
export async function toPng(image: HTMLImageElement, isVector: boolean): Promise<RasterImage | null> {
  // Firefox reports 0 for an SVG without its own size.
  const width = image.naturalWidth || 300;
  const height = image.naturalHeight || 150;
  const enlarge = isVector ? Math.max(1, VECTOR_MIN_WIDTH / width) : 1;
  const scale = Math.min(enlarge, MAX_SIDE / width, MAX_SIDE / height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return null;
    return { data: new Uint8Array(await blob.arrayBuffer()), type: 'png', width: canvas.width, height: canvas.height };
  } catch {
    return null;
  }
}
