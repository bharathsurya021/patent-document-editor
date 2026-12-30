/**
 * Loads figure images in the browser that is showing them. Nothing is sent
 * anywhere: remote URLs are only fetched, and a failure is reported, not thrown.
 */
import { decode, canRasterise, toPng } from './raster';
import { excerpt, type Warnings } from './warnings';
import { stringAttr, walk, type Node } from './nodes';

export interface RasterImage {
  data: Uint8Array;
  type: 'png' | 'jpg';
  /** Pixel size. */
  width: number;
  height: number;
}

/** Usable images by `src`; a missing entry means the image could not be loaded. */
export type ImageMap = ReadonlyMap<string, RasterImage>;

const FETCH_TIMEOUT_MS = 20_000;
const CONCURRENCY = 6;

export async function loadImages(doc: Node, warnings: Warnings): Promise<ImageMap> {
  const names = new Map<string, string>();
  walk(doc, (node) => {
    if (node.type !== 'figure') return;
    const src = stringAttr(node, 'src');
    if (!names.has(src)) names.set(src, stringAttr(node, 'alt'));
  });

  const images = new Map<string, RasterImage>();
  const queue = [...names];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [src, alt] = next;
      try {
        images.set(src, await loadImage(src));
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown error';
        warnings.add(`Image "${imageName(src, alt)}" could not be exported and was replaced by a placeholder (${reason}).`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return images;
}

export function placeholderText(figure: Node): string {
  return `[Image: ${stringAttr(figure, 'alt').trim() || 'no description'}]`;
}

function imageName(src: string, alt: string): string {
  if (alt.trim()) return excerpt(alt);
  return src.startsWith('data:') ? 'embedded image' : excerpt(src, 60) || 'no source';
}

async function loadImage(src: string): Promise<RasterImage> {
  const bytes = await fetchBytes(src);
  const kind = sniff(bytes);
  if (!kind) throw new Error('not a supported image');

  const native = kind === 'png' ? readPng(bytes) : kind === 'jpeg' ? readJpeg(bytes) : null;
  if (!canRasterise) {
    if (!native) throw new Error(`damaged file, or ${kind} needs a browser to convert`);
    return native;
  }
  // Decoding first proves the file is sound, so it cannot break the document later.
  const decoded = await decode(bytes, `image/${kind === 'svg' ? 'svg+xml' : kind}`);
  if (!decoded) throw new Error('the file is damaged');
  if (native) return native;
  const converted = await toPng(decoded, kind === 'svg');
  if (!converted) throw new Error('conversion failed');
  return converted;
}

async function fetchBytes(src: string): Promise<Uint8Array> {
  if (!src) throw new Error('no source');
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(src)?.[1].toLowerCase();
  if (scheme && !['http', 'https', 'data', 'blob'].includes(scheme)) throw new Error(`"${scheme}:" is not allowed`);
  let response: Response;
  try {
    response = await fetch(src, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch {
    throw new Error('unreachable or blocked by its server');
  }
  if (!response.ok) throw new Error(`server answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'avif' | 'svg';

/** Identifies the format by content; servers and data URLs often mislabel it. */
function sniff(bytes: Uint8Array): ImageKind | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(1, 4) === 'PNG') return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  if (ascii(0, 4) === 'GIF8') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(0, 2) === 'BM') return 'bmp';
  if (ascii(4, 8) === 'ftyp' && /avi[fs]/.test(ascii(8, 32))) return 'avif';
  return /<svg[\s>]/i.test(new TextDecoder().decode(bytes.subarray(0, 4096))) ? 'svg' : null;
}

/** Accepts complete 8-bit, non-interlaced PNGs; anything else goes through the canvas. */
function readPng(bytes: Uint8Array): RasterImage | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33) return null;
  const isPlain = bytes[24] <= 8 && bytes[28] === 0;
  let hasData = false;
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === 'IDAT') hasData = true;
    if (type === 'IEND') {
      const [width, height] = [view.getUint32(16), view.getUint32(20)];
      return isPlain && hasData && width && height ? { data: bytes, type: 'png', width, height } : null;
    }
    at += length + 12;
  }
  return null;
}

/** Accepts upright grey or RGB JPEGs; Word ignores EXIF rotation, so rotated ones are redrawn. */
function readJpeg(bytes: Uint8Array): RasterImage | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff; ) {
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      const [height, width, channels] = [view.getUint16(at + 5), view.getUint16(at + 7), bytes[at + 9]];
      return width && height && channels !== 4 ? { data: bytes, type: 'jpg', width, height } : null;
    }
    const length = view.getUint16(at + 2);
    if (marker === 0xe1 && exifOrientation(view, at + 4, length - 2) > 1) return null;
    at += length + 2;
  }
  return null;
}

function exifOrientation(view: DataView, start: number, length: number): number {
  const tiff = start + 6;
  if (length < 20 || tiff + 14 > view.byteLength || view.getUint32(start) !== 0x45786966) return 1;
  const little = view.getUint16(tiff) === 0x4949;
  const directory = tiff + view.getUint32(tiff + 4, little);
  if (directory + 2 > view.byteLength) return 1;
  const count = view.getUint16(directory, little);
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (entry + 12 > view.byteLength) return 1;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
  }
  return 1;
}
