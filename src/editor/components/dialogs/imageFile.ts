import { isSafeImageSrc, normalizeLink } from '../../urls';

/** SVG is left out: it can carry scripts and neither export format embeds it reliably. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;

/** Returns what is wrong with the file, or null. */
export function imageFileProblem(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) {
    return `"${file.name}" is not a supported image. Choose a PNG, JPEG, GIF or WebP file.`;
  }
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > MAX_BYTES) {
    const megabytes = (file.size / (1024 * 1024)).toFixed(1);
    return `"${file.name}" is ${megabytes} MB. The limit is 10 MB.`;
  }
  return null;
}

/** A usable image address (absolute, root-relative or image data), or null. */
export function normalizeImageUrl(input: string): string | null {
  const value = input.trim();
  if (/^(data:image\/|\.{0,2}\/)/i.test(value)) return isSafeImageSrc(value) ? value : null;
  const url = normalizeLink(value);
  return url && /^https?:/i.test(url) ? url : null;
}
