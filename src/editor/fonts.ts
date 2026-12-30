/** Fonts and sizes, shared by the canvas, both exporters and Word import. Sizes are in points. */
import type { JSONContent } from './types';

export interface FontStyle {
  family: string;
  size: number;
}

export interface FontChoice {
  name: string;
  /** Fallbacks for computers without the font; the first has the same letter widths. */
  fallback: string;
}

export const FONTS: readonly FontChoice[] = [
  { name: 'Arial', fallback: "Arimo, 'Liberation Sans', Helvetica, sans-serif" },
  { name: 'Calibri', fallback: 'Carlito, sans-serif' },
  { name: 'Cambria', fallback: 'Caladea, serif' },
  { name: 'Courier New', fallback: "Cousine, 'Liberation Mono', Courier, monospace" },
  { name: 'Georgia', fallback: 'Gelasio, serif' },
  { name: 'Times New Roman', fallback: "Tinos, 'Liberation Serif', Times, serif" },
];

export const FONT_SIZES: readonly number[] = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];

export const DEFAULT_FONT: FontStyle = { family: 'Times New Roman', size: 12 };

/** The mark for text that differs from the document's font: `{ fontFamily, fontSize }`, each may be null. */
export const FONT_MARK = 'textStyle';

const MIN_SIZE = 1;
const MAX_SIZE = 400;
const NOT_A_FONT = /^(?:inherit|initial|unset|revert|serif|sans-serif|monospace|cursive|fantasy|math|system-ui|ui-[\w-]+)$/i;

/** A plain font name, or null. Names end up in style attributes, so anything unusual is refused. */
export function normalizeFontFamily(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.split(',')[0].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._&-]{0,59}$/u.test(name) || NOT_A_FONT.test(name)) return null;
  return FONTS.find((font) => font.name.toLowerCase() === name.toLowerCase())?.name ?? name;
}

/** A size in points, to the nearest half as in Word, or null. */
export function normalizeFontSize(value: unknown): number | null {
  const size = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < MIN_SIZE || size > MAX_SIZE) return null;
  return Math.round(size * 2) / 2;
}

/** The font a document is set in, from the attributes of its `doc` node. */
export function documentFont(attrs: Record<string, unknown> | null | undefined): FontStyle {
  return {
    family: normalizeFontFamily(attrs?.fontFamily) ?? DEFAULT_FONT.family,
    size: normalizeFontSize(attrs?.fontSize) ?? DEFAULT_FONT.size,
  };
}

/** Relative to the document's size: 20, 16, 14 and 13 pt headings over 12 pt text. */
const HEADING_SCALE = [20 / 12, 16 / 12, 14 / 12, 13 / 12];
const CAPTION_SCALE = 10 / 12;

/** The size text has in a block before any mark applies. Every other block uses the document's size. */
export function headingSize(level: number, documentSize: number): number {
  const scale = HEADING_SCALE[Math.min(Math.max(Math.trunc(level) || 1, 1), HEADING_SCALE.length) - 1];
  return Math.round(documentSize * scale * 2) / 2;
}

export function captionSize(documentSize: number): number {
  return Math.round(documentSize * CAPTION_SCALE * 2) / 2;
}

/** What a node's own font mark sets. */
export function fontMarkOf(node: JSONContent): { family: string | null; size: number | null } {
  const attrs = node.marks?.find((mark) => mark.type === FONT_MARK)?.attrs;
  return { family: normalizeFontFamily(attrs?.fontFamily), size: normalizeFontSize(attrs?.fontSize) };
}

/** A list item's number looks like the first text of its first paragraph. */
export function itemFont(item: JSONContent): { family: string | null; size: number | null } {
  const first = item.content?.[0]?.content?.find((node) => node.type !== 'hardBreak');
  return first ? fontMarkOf(first) : { family: null, size: null };
}

/** A complete CSS `font-family` value. */
export function fontStack(family: string): string {
  const fallback = FONTS.find((font) => font.name === family)?.fallback ?? "'Times New Roman', serif";
  return `"${family}", ${fallback}`;
}
