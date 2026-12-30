import { fontMarkOf } from '../../fonts';
import type { JSONContent } from '../../types';

export type Node = JSONContent;
export type Align = 'left' | 'center' | 'right' | 'justify';

const ALIGNMENTS: readonly unknown[] = ['left', 'center', 'right', 'justify'];
const MAX_INDENT = 8;

export interface Marks {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  superscript: boolean;
  subscript: boolean;
  code: boolean;
  href: unknown;
  /** Null where the text follows its block. Code has a font of its own. */
  family: string | null;
  size: number | null;
}

export function children(node: Node): Node[] {
  return Array.isArray(node.content) ? node.content : [];
}

/** All text below a node, with hard breaks as newlines. */
export function plainText(node: Node): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'inlineMath') return latexOf(node);
  return children(node).map(plainText).join('');
}

export function alignOf(node: Node): Align | undefined {
  const value: unknown = node.attrs?.textAlign;
  return ALIGNMENTS.includes(value) ? (value as Align) : undefined;
}

export function indentOf(node: Node): number {
  return clamp(Math.trunc(numberAttr(node, 'indent', 0)), 0, MAX_INDENT);
}

export function headingLevel(node: Node): 1 | 2 | 3 | 4 {
  return clamp(Math.trunc(numberAttr(node, 'level', 1)), 1, 4) as 1 | 2 | 3 | 4;
}

export function latexOf(node: Node): string {
  return stringAttr(node, 'latex');
}

export function stringAttr(node: Node, name: string): string {
  const value: unknown = node.attrs?.[name];
  return typeof value === 'string' ? value : '';
}

export function numberAttr(node: Node, name: string, fallback: number): number {
  const raw: unknown = node.attrs?.[name];
  const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function marksOf(node: Node): Marks {
  const marks = node.marks ?? [];
  const has = (type: string) => marks.some((mark) => mark.type === type);
  const font = has('code') ? { family: null, size: null } : fontMarkOf(node);
  return {
    ...font,
    bold: has('bold'),
    italic: has('italic'),
    underline: has('underline'),
    strike: has('strike'),
    superscript: has('superscript'),
    subscript: has('subscript'),
    code: has('code'),
    href: marks.find((mark) => mark.type === 'link')?.attrs?.href,
  };
}

const INLINE_TYPES = new Set(['text', 'hardBreak', 'inlineMath']);

/** Whether an unknown node holds inline content rather than blocks. */
export function hasInlineContent(node: Node): boolean {
  return children(node).some((child) => INLINE_TYPES.has(child.type ?? ''));
}

export function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const child of children(node)) walk(child, visit);
}
