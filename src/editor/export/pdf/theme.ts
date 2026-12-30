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

export const LINE_HEIGHT = 1.45;
/** Space below a paragraph, in em. */
export const PARAGRAPH_GAP = 0.67;
export const LIST_GAP = 3;
export const CODE_SIZE = 9.5;

/** By heading level: space above and below. */
export const HEADINGS = [
  { above: 16, below: 6 },
  { above: 14, below: 5 },
  { above: 12, below: 4 },
  { above: 10, below: 3 },
] as const;
