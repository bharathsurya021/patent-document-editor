const MAX_LENGTH = 100;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Derives a file name that is valid on Windows, macOS and Linux. */
export function exportFileName(title: string, extension: string): string {
  const base = [
    ...title
      .normalize('NFC')
      // Path and shell separators, control characters, and bidi overrides that can disguise an extension.
      .replace(/[<>:"/\\|?*\p{Cc}\p{Cs}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, ' ')
      .replace(/\s+/g, ' '),
  ]
    .slice(0, MAX_LENGTH)
    .join('')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const safe = !base ? 'document' : RESERVED.test(base.split('.')[0]) ? `${base}_` : base;
  return `${safe}.${extension}`;
}
