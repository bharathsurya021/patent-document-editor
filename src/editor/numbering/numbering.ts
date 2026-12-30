/**
 * Ordered-list numbering. The single source of truth for list labels: the
 * canvas, the settings dialog and both exporters all call `resolveLists`.
 */

export const NUMBER_STYLES = [
  'auto',
  'decimal',
  'lower-alpha',
  'upper-alpha',
  'lower-roman',
  'upper-roman',
] as const;

export type NumberStyle = (typeof NUMBER_STYLES)[number];

/** Attributes stored on every `orderedList` node. */
export interface NumberingAttrs {
  /** First number. Ignored while `continued` finds an earlier list. */
  start: number;
  /** `auto` picks 1 / a / i by nesting depth. */
  numStyle: NumberStyle;
  prefix: string;
  suffix: string;
  /** Minimum digits, zero-padded. Applies to decimal numbers only. */
  pad: number;
  /**
   * Continue from an earlier ordered list at the same nesting depth: the last
   * one with the same format, else the last one of any format.
   */
  continued: boolean;
}

export const DEFAULT_NUMBERING: NumberingAttrs = {
  start: 1,
  numStyle: 'auto',
  prefix: '',
  suffix: '.',
  pad: 0,
  continued: false,
};

export const MAX_PAD = 10;
export const MAX_START = 9_999_999;
const MAX_AFFIX_LENGTH = 12;

const AUTO_STYLES = ['decimal', 'lower-alpha', 'lower-roman'] as const;

export type ConcreteNumberStyle = Exclude<NumberStyle, 'auto'>;

export function concreteStyle(style: NumberStyle, depth: number): ConcreteNumberStyle {
  return style === 'auto' ? AUTO_STYLES[depth % AUTO_STYLES.length] : style;
}

/** Coerces untrusted attributes (pasted HTML, host JSON) to valid values. */
export function normalizeNumbering(raw: Record<string, unknown> | null | undefined): NumberingAttrs {
  const attrs = raw ?? {};
  return {
    start: clampInt(attrs.start, 0, MAX_START, DEFAULT_NUMBERING.start),
    numStyle: NUMBER_STYLES.includes(attrs.numStyle as NumberStyle)
      ? (attrs.numStyle as NumberStyle)
      : DEFAULT_NUMBERING.numStyle,
    prefix: affix(attrs.prefix, DEFAULT_NUMBERING.prefix),
    suffix: affix(attrs.suffix, DEFAULT_NUMBERING.suffix),
    pad: clampInt(attrs.pad, 0, MAX_PAD, DEFAULT_NUMBERING.pad),
    continued: attrs.continued === true,
  };
}

function affix(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value.slice(0, MAX_AFFIX_LENGTH) : fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function formatNumber(value: number, style: ConcreteNumberStyle, pad = 0): string {
  switch (style) {
    case 'decimal':
      return String(value).padStart(pad, '0');
    case 'lower-alpha':
      return toAlpha(value);
    case 'upper-alpha':
      return toAlpha(value).toUpperCase();
    case 'lower-roman':
      return toRoman(value).toLowerCase();
    case 'upper-roman':
      return toRoman(value);
  }
}

/** a..z, aa, bb..zz, aaa: the sequence Word uses, so exports agree. */
function toAlpha(value: number): string {
  if (value < 1 || value > 780) return String(value);
  const letter = String.fromCharCode(97 + ((value - 1) % 26));
  return letter.repeat(Math.floor((value - 1) / 26) + 1);
}

const ROMAN: ReadonlyArray<[number, string]> = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

function toRoman(value: number): string {
  if (value < 1 || value > 3999) return String(value);
  let rest = value;
  let out = '';
  for (const [size, symbol] of ROMAN) {
    while (rest >= size) {
      out += symbol;
      rest -= size;
    }
  }
  return out;
}

export function formatLabel(value: number, attrs: NumberingAttrs, depth = 0): string {
  const style = concreteStyle(attrs.numStyle, depth);
  return `${attrs.prefix}${formatNumber(value, style, attrs.pad)}${attrs.suffix}`;
}

export interface ResolvedList<T> {
  node: T;
  attrs: NumberingAttrs;
  /** Nesting depth among lists of any kind; 0 is outermost. */
  depth: number;
  /** Actual first number after applying `continued`. */
  start: number;
  /** Index in the returned array of the list this one continues, or null. */
  continues: number | null;
  /** One label per direct list item. */
  labels: string[];
}

export function isSameFormat(a: NumberingAttrs, b: NumberingAttrs): boolean {
  return a.numStyle === b.numStyle && a.prefix === b.prefix && a.suffix === b.suffix && a.pad === b.pad;
}

/**
 * The list that a continued list picks up from. Matching the format first lets
 * `[0045]` resume after claims numbered `1.` instead of counting on from them.
 */
export function findContinued<L extends { attrs: NumberingAttrs; depth: number }>(
  earlier: readonly L[],
  attrs: NumberingAttrs,
  depth: number,
): L | undefined {
  const candidates = earlier.filter((list) => list.depth === depth);
  return candidates.findLast((list) => isSameFormat(list.attrs, attrs)) ?? candidates.at(-1);
}

export interface TreeReader<T> {
  type(node: T): string;
  attrs(node: T): Record<string, unknown> | null | undefined;
  children(node: T): readonly T[];
}

/**
 * Resolves every ordered list under `root`, in document (pre-)order.
 * A continued list without an earlier list to follow uses its own `start`.
 */
export function resolveLists<T>(root: T, reader: TreeReader<T>): ResolvedList<T>[] {
  const resolved: ResolvedList<T>[] = [];

  const visit = (node: T, depth: number) => {
    const type = reader.type(node);
    const children = reader.children(node);
    const isList = type === 'orderedList' || type === 'bulletList';

    if (type === 'orderedList') {
      const attrs = normalizeNumbering(reader.attrs(node));
      const previous = attrs.continued ? findContinued(resolved, attrs, depth) : undefined;
      const start = previous ? previous.start + previous.labels.length : attrs.start;
      resolved.push({
        node,
        attrs,
        depth,
        start,
        continues: previous ? resolved.indexOf(previous) : null,
        labels: children.map((_, i) => formatLabel(start + i, attrs, depth)),
      });
    }

    for (const child of children) visit(child, isList ? depth + 1 : depth);
  };

  visit(root, 0);
  return resolved;
}

interface JsonNode {
  type?: string;
  attrs?: Record<string, unknown> | null;
  content?: JsonNode[];
}

/** Reader for document JSON, as used by the exporters. */
export const jsonReader: TreeReader<JsonNode> = {
  type: (node) => node.type ?? '',
  attrs: (node) => node.attrs,
  children: (node) => node.content ?? [],
};
