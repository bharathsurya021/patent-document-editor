/** URL allow-lists. Applied on input, on parse and on render. */

const LINK_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:'];

/** Returns a safe absolute link, adding https:// to bare domains, or null. */
export function normalizeLink(input: string): string | null {
  const value = input.trim();
  if (!value || /\s/.test(value)) return null;
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value) && !/^[^/:]+\.[^/:]+:\d+/.test(value);
  let candidate = value;
  if (!hasScheme) {
    candidate = /^[^@/]+@[^@/]+\.[^@/]+$/.test(value) ? `mailto:${value}` : `https://${value}`;
  }
  try {
    const url = new URL(candidate);
    if (!LINK_PROTOCOLS.includes(url.protocol)) return null;
    if (url.protocol.startsWith('http') && !url.hostname) return null;
    return candidate;
  } catch {
    return null;
  }
}

export function isSafeLink(href: string): boolean {
  try {
    return LINK_PROTOCOLS.includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

export function isSafeImageSrc(src: unknown): src is string {
  if (typeof src !== 'string' || !src) return false;
  if (/^data:/i.test(src)) return /^data:image\//i.test(src);
  try {
    return ['http:', 'https:', 'blob:'].includes(new URL(src, 'https://relative.invalid').protocol);
  } catch {
    return false;
  }
}
