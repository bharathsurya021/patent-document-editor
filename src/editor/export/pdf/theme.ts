/** A4 with one-inch margins, in points. */
export const PAGE = { width: 595.28, height: 841.89, margin: 72 };

export const COLORS = {
  text: '#111827',
  heading: '#1F2937',
  link: '#1D4ED8',
  muted: '#4B5563',
  rule: '#9CA3AF',
  border: '#BFC5CE',
  headerFill: '#F1F3F6',
  codeFill: '#F4F5F7',
} as const;

export const BODY = { size: 10.5, lineHeight: 1.45, gap: 7 };
export const LIST_GAP = 3;
export const CODE_SIZE = 9.5;
export const CAPTION_SIZE = 9;

/** By heading level: size, space above and space below. */
export const HEADINGS = [
  { size: 18, above: 16, below: 6 },
  { size: 14, above: 14, below: 5 },
  { size: 12, above: 12, below: 4 },
  { size: 10.5, above: 10, below: 3 },
] as const;
