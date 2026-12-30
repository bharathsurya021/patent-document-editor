/** Fonts and sizes: what Word shows for each run, and what of it the document needs to say. */
import type { JSONContent } from '@tiptap/core';
import {
  captionSize, documentFont, FONT_MARK, fontMarkOf, headingSize, normalizeFontFamily, normalizeFontSize, type FontStyle,
} from '../../fonts';
import { attr, child, path, twips } from './xml';

/** What a style or run says about its font. Null where it says nothing. */
export interface FontSettings {
  family: string | null;
  size: number | null;
}

/** Used when neither the file nor its styles name a font. */
const WORD_FALLBACK: FontStyle = { family: 'Times New Roman', size: 10 };

/** These draw pictures or symbols, which arrive as ordinary characters instead. */
const SYMBOL_FONT = /^(symbol|wingdings\b.*|webdings|mt extra|marlett|.*dingbats)$/i;

export class ThemeFonts {
  private readonly major: string | null;
  private readonly minor: string | null;

  constructor(theme: Element | null) {
    const scheme = path(theme, 'themeElements', 'fontScheme');
    const latin = (name: string) => attr(path(scheme, name, 'latin'), 'typeface') || null;
    this.major = latin('majorFont');
    this.minor = latin('minorFont');
  }

  /** Reads `rFonts` and `sz` from run properties. */
  settings(props: Element | null | undefined): FontSettings {
    const fonts = child(props, 'rFonts');
    const named = (script: 'ascii' | 'hAnsi') => {
      // A theme reference wins over a name beside it.
      const theme = attr(fonts, `${script}Theme`);
      const fromTheme = theme && (theme.startsWith('major') ? this.major : this.minor);
      return usable(fromTheme || attr(fonts, script));
    };
    return { family: named('ascii') ?? named('hAnsi'), size: sizeOf(attr(child(props, 'sz'), 'val')) };
  }
}

function usable(name: string | null): string | null {
  const family = normalizeFontFamily(name);
  if (!family || SYMBOL_FONT.test(family)) return null;
  // The same letters as Cambria, but with line spacing meant for tall formulas.
  return family === 'Cambria Math' ? 'Cambria' : family;
}

/** Half-points, or a length with a unit in the strict format. */
function sizeOf(value: string | null): number | null {
  if (!value) return null;
  if (/^[\d.]+$/.test(value)) return normalizeFontSize(Number(value) / 2);
  const length = twips(value);
  return length === null ? null : normalizeFontSize(length / 20);
}

/** The nearest setting wins, for font and size separately. */
export function resolveFont(sources: readonly FontSettings[]): FontStyle {
  return {
    family: sources.find(({ family }) => family)?.family ?? WORD_FALLBACK.family,
    size: sources.find(({ size }) => size)?.size ?? WORD_FALLBACK.size,
  };
}

/** Marks text with everything Word shows; `settleFonts` later keeps only what differs. */
export function fontMark({ family, size }: FontStyle): NonNullable<JSONContent['marks']>[number] {
  return { type: FONT_MARK, attrs: { fontFamily: family, fontSize: size } };
}

/** The font most of the running text is in. Null without running text. */
export function commonFont(blocks: readonly JSONContent[]): FontStyle | null {
  const families = new Map<string, number>();
  const sizes = new Map<number, number>();
  const visit = (node: JSONContent) => {
    if (['heading', 'figure', 'table', 'codeBlock'].includes(node.type ?? '')) return;
    const length = node.text?.trim().length ?? 0;
    const { family, size } = fontMarkOf(node);
    if (length && family) families.set(family, (families.get(family) ?? 0) + length);
    if (length && size) sizes.set(size, (sizes.get(size) ?? 0) + length);
    node.content?.forEach(visit);
  };
  blocks.forEach(visit);
  const family = mostCommon(families);
  const size = mostCommon(sizes);
  return family && size ? { family, size } : null;
}

function mostCommon<T>(counts: ReadonlyMap<T, number>): T | undefined {
  return [...counts].reduce<[T, number] | undefined>((best, entry) => (best && best[1] >= entry[1] ? best : entry), undefined)?.[0];
}

/** Sets the document's font and leaves marks only on text that looks different. */
export function settleFonts(doc: JSONContent, font: FontStyle): void {
  doc.attrs = { ...doc.attrs, fontFamily: font.family, fontSize: font.size };
  const base = documentFont(doc.attrs);
  const visit = (node: JSONContent) => {
    if (node.content?.some(isInline)) settleText(node.content, { family: base.family, size: shownSize(node, base.size) });
    else node.content?.forEach(visit);
  };
  visit(doc);
}

/** The size a block gives its text by itself. */
function shownSize(block: JSONContent, documentSize: number): number {
  if (block.type === 'heading') return headingSize(Number(block.attrs?.level), documentSize);
  return block.type === 'figure' ? captionSize(documentSize) : documentSize;
}

function isInline(node: JSONContent): boolean {
  return node.type === 'text' || node.type === 'hardBreak' || node.type === 'inlineMath';
}

function settleText(nodes: readonly JSONContent[], shown: FontStyle): void {
  const texts = nodes.filter((node) => node.type === 'text' && !node.marks?.some((mark) => mark.type === 'code'));
  // Text the import added itself, such as a heading's number, looks like what follows it.
  texts.forEach((node, i) => {
    if (markOf(node)) return;
    const model = texts.slice(i + 1).find(markOf) ?? texts.slice(0, i).findLast(markOf);
    const mark = model && markOf(model);
    if (mark) node.marks = [...(node.marks ?? []), { ...mark }];
  });
  for (const node of texts) {
    const { family, size } = fontMarkOf(node);
    const attrs = { fontFamily: family === shown.family ? null : family, fontSize: size === shown.size ? null : size };
    const others = (node.marks ?? []).filter((mark) => mark.type !== FONT_MARK);
    const marks = attrs.fontFamily || attrs.fontSize ? [...others, { type: FONT_MARK, attrs }] : others;
    if (marks.length) node.marks = marks;
    else delete node.marks;
  }
  // Formulas name no text font of their own; they follow a line that has a single look.
  const looks = new Set(texts.map((node) => JSON.stringify(markOf(node) ?? null)));
  const common = looks.size === 1 ? markOf(texts[0]) : undefined;
  if (!common) return;
  for (const node of nodes) if (node.type === 'inlineMath') node.marks = [{ ...common }];
}

function markOf(node: JSONContent) {
  return node.marks?.find((mark) => mark.type === FONT_MARK);
}
